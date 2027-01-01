import * as L from "leaflet";
import type { MediaClient } from "../core/media.js";
import { previewResourceURL } from "../core/player-preview.js";
import type { MapBounds } from "./campaign-map.js";
import { uiText } from "./ui-localization.js";

const lowestZoom = -8;
const highestZoom = 2;

/** A position on a map image, as fractions of its width and height. */
export interface MapPosition {
  readonly x: number;
  readonly y: number;
}

/** A map image that is ready to draw: tiles when the host has them, else the original. */
export interface MapImage {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly tiles: Awaited<ReturnType<MediaClient["mapTiles"]>> | undefined;
}

export async function loadMapImage(
  media: MediaClient,
  url: string,
  signal: AbortSignal,
): Promise<MapImage> {
  const tiles = await media.mapTiles(url, signal).catch((cause: unknown) => {
    if (signal.aborted) throw cause;
    return undefined;
  });
  if (tiles !== undefined) return { url, width: tiles.width, height: tiles.height, tiles };
  const image = await loadImage(url, signal);
  return { url, width: image.naturalWidth, height: image.naturalHeight, tiles: undefined };
}

export interface MapCanvasEvents {
  /** The zoom or the lowest zoom, at which the whole map fits, changed. */
  readonly zoomed: () => void;
  readonly clicked: (position: MapPosition) => void;
  /** Neither the tiles nor the original image could be drawn. */
  readonly failed: () => void;
}

/** The drawn map: one image with a layer of locations and a layer of events. */
export class MapCanvas {
  readonly image: MapImage;
  readonly locations: L.LayerGroup;
  readonly events: L.LayerGroup;
  readonly #map: L.Map;
  readonly #resize: ResizeObserver;
  readonly #disposed = new AbortController();
  readonly #notify: MapCanvasEvents;
  #minZoom = lowestZoom;

  constructor(container: HTMLElement, image: MapImage, notify: MapCanvasEvents) {
    this.image = image;
    this.#notify = notify;
    const map = L.map(container, {
      crs: L.CRS.Simple,
      minZoom: lowestZoom,
      maxZoom: highestZoom,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 120,
      zoomControl: false,
      attributionControl: false,
      zoomAnimation: false,
    });
    this.#map = map;
    if (image.tiles === undefined) this.#drawOriginal();
    else this.#drawTiles(image.tiles);
    this.locations = L.layerGroup().addTo(map);
    this.events = L.layerGroup().addTo(map);
    this.#updateMinZoom();
    map.fitBounds(this.#bounds);
    map.on("zoomend", notify.zoomed);
    map.on("click", (event: L.LeafletMouseEvent) => notify.clicked(this.position(event.latlng)));
    this.#resize = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      this.#updateMinZoom();
      notify.zoomed();
    });
    this.#resize.observe(container);
  }

  dispose(): void {
    this.#disposed.abort();
    this.#resize.disconnect();
    this.#map.remove();
  }

  get zoom(): number {
    return this.#map.getZoom();
  }

  get minZoom(): number {
    return this.#minZoom;
  }

  /** What the map shows, to restore on another canvas of the same image. */
  get view(): { readonly center: L.LatLng; readonly zoom: number } {
    return { center: this.#map.getCenter(), zoom: this.#map.getZoom() };
  }

  set view(view: { readonly center: L.LatLng; readonly zoom: number }) {
    this.#map.setView(view.center, view.zoom);
  }

  point({ x, y }: MapPosition): L.LatLng {
    return L.latLng(-y * this.image.height, x * this.image.width);
  }

  position(point: L.LatLng): MapPosition {
    return { x: point.lng / this.image.width, y: -point.lat / this.image.height };
  }

  /** The map position under a point of the browser window. */
  positionAt(clientX: number, clientY: number): MapPosition {
    const box = this.#map.getContainer().getBoundingClientRect();
    return this.position(
      this.#map.containerPointToLatLng(L.point(clientX - box.left, clientY - box.top)),
    );
  }

  zoomIn(): void {
    this.#map.zoomIn();
  }

  zoomOut(): void {
    this.#map.zoomOut();
  }

  zoomTo(zoom: number): void {
    this.#map.setZoom(zoom);
  }

  show(position: MapPosition, zoom: number): void {
    this.#map.setView(this.point(position), Math.min(highestZoom, zoom));
  }

  panTo(position: MapPosition): void {
    this.#map.panTo(this.point(position));
  }

  fit(): void {
    this.#map.fitBounds(this.#bounds);
  }

  fitPositions(positions: readonly MapPosition[]): void {
    this.#map.fitBounds(L.latLngBounds(positions.map((position) => this.point(position))), {
      maxZoom: 0,
      padding: [30, 30],
    });
  }

  get visibleBounds(): MapBounds {
    const bounds = this.#map.getBounds();
    const topLeft = this.position(bounds.getNorthWest());
    const bottomRight = this.position(bounds.getSouthEast());
    return {
      x1: clamp(topLeft.x),
      y1: clamp(topLeft.y),
      x2: clamp(bottomRight.x),
      y2: clamp(bottomRight.y),
    };
  }

  set visibleBounds(bounds: MapBounds) {
    this.#map.fitBounds(
      L.latLngBounds(
        this.point({ x: bounds.x1, y: bounds.y1 }),
        this.point({ x: bounds.x2, y: bounds.y2 }),
      ),
    );
  }

  get #bounds(): L.LatLngBounds {
    return L.latLngBounds([-this.image.height, 0], [0, this.image.width]);
  }

  #drawOriginal(): void {
    L.imageOverlay(previewResourceURL(this.image.url), this.#bounds).addTo(this.#map);
  }

  #drawTiles(tiles: NonNullable<MapImage["tiles"]>): void {
    const { url } = this.image;
    const layer = L.tileLayer(previewResourceURL(`${url}/tiles/v1/{z}/{x}/{y}`), {
      tileSize: tiles.tileSize,
      noWrap: true,
      bounds: this.#bounds,
      minZoom: lowestZoom,
      maxZoom: highestZoom,
      minNativeZoom: -tiles.depth,
      maxNativeZoom: 0,
      zoomOffset: tiles.depth,
    });
    layer.on("tileloadstart", (event: L.TileEvent) => {
      // v1 tiles include one real source pixel of right/bottom overlap.
      event.tile.style.width = `${tiles.tileSize + 1}px`;
      event.tile.style.height = `${tiles.tileSize + 1}px`;
    });
    const { signal } = this.#disposed;
    let fallingBack = false;
    layer.on("tileerror", () => {
      if (fallingBack || signal.aborted) return;
      fallingBack = true;
      // A broken/evicted cache must not leave a partially blank map. Keep
      // this viewport and its edits while loading the immutable original.
      void loadImage(url, signal)
        .then(() => {
          if (signal.aborted) return;
          this.#drawOriginal();
          layer.remove();
        })
        .catch(() => {
          if (!signal.aborted) this.#notify.failed();
        });
    });
    layer.addTo(this.#map);
  }

  #updateMinZoom(): void {
    const size = this.#map.getSize();
    if (size.x <= 0 || size.y <= 0) return;
    const wasFit = this.#map.getZoom() <= this.#minZoom;
    // Compute independently of the current minZoom so shrinking a viewport can lower the limit again.
    const fitted = Math.log2(Math.min(size.x / this.image.width, size.y / this.image.height));
    this.#minZoom = Math.max(lowestZoom, Math.min(highestZoom, Math.floor(fitted * 4) / 4));
    this.#map.setMinZoom(this.#minZoom);
    // Responsive layout can resize the canvas more than once; keep a fitted map fitted throughout.
    if (wasFit) this.#map.fitBounds(this.#bounds, { animate: false });
  }
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      image.src = "";
      reject(signal.reason);
    };
    image.onload = () => {
      cleanup();
      if (image.naturalWidth && image.naturalHeight) resolve(image);
      else reject(new Error(uiText("Empty image")));
    };
    image.onerror = () => {
      cleanup();
      reject(new Error(uiText("Image unavailable")));
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else image.src = previewResourceURL(url);
  });
}
