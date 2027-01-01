import * as L from "leaflet";
import { previewResourceURL } from "../core/player-preview.js";
import { createUiIcon } from "../ui/icons/index.js";
import { markerGlowLayers } from "./campaign-attitude-glow.js";
import type { MapEventPoint, MapLocation } from "./campaign-map.js";
import type { MapCanvas, MapPosition } from "./map-canvas.js";

export interface MarkerBehavior {
  /** Where an unsaved move put the marker, when that differs from the saved position. */
  readonly moved: MapPosition | undefined;
  readonly draggable: boolean;
  readonly open: () => void;
  readonly dragStarted: (marker: L.Marker) => void;
  readonly dropped: (position: MapPosition) => void;
}

/** Draws one location pin with its icon and attitude glow. */
export function drawLocationMarker(
  canvas: MapCanvas,
  location: MapLocation,
  behavior: MarkerBehavior,
): void {
  const node = document.createElement("span");
  node.className = "sc-pin";
  node.setAttribute("aria-hidden", "true");
  const sprite = location.markerSprite;
  const hasIconVisual = Boolean(location.markerIcon || sprite);
  const layers = markerGlowLayers(location.attitudes, location.markerSize, hasIconVisual);
  for (const layer of layers) {
    const visual = document.createElement(location.markerIcon ? "img" : "span");
    visual.className = `sc-pin-${hasIconVisual ? "icon" : "glyph"}${layers.length > 1 ? "-segment" : ""}${sprite ? ` ui-marker-sprite${sprite.pixelated ? " is-pixelated" : ""}` : ""}`;
    if (sprite) visual.setAttribute("style", sprite.style);
    visual.style.filter = layer.filter;
    visual.style.clipPath = layer.clipPath;
    if (visual instanceof HTMLImageElement) {
      visual.src = previewResourceURL(location.markerIcon);
      visual.alt = "";
      visual.draggable = false;
    } else if (!sprite) {
      visual.append(createUiIcon(document, "locations"));
      visual.style.fontSize = `${Math.round(location.markerSize * 0.85)}px`;
    }
    node.append(visual);
  }
  drawMarker(canvas, canvas.locations, location, behavior, {
    icon: { html: node, className: "sc-marker", size: location.markerSize },
    data: "data-location-key",
  });
}

/** Draws one event pin: its session's number, or a spark for earlier history. */
export function drawEventMarker(
  canvas: MapCanvas,
  point: MapEventPoint,
  behavior: MarkerBehavior,
): void {
  const node = document.createElement("span");
  node.className = point.sitting ? "sc-event-marker is-sitting" : "sc-event-marker is-past";
  const label = document.createElement("span");
  label.className = "sc-event-marker-label";
  if (point.sitting) label.textContent = `S${point.sitting}`;
  else label.append(createUiIcon(document, "sparkle", { className: "ui-icon-sm" }));
  node.append(label);
  drawMarker(canvas, canvas.events, point, behavior, {
    icon: { html: node, className: "sc-event-pin", size: 28 },
    data: "data-event-key",
    above: true,
  });
}

/** Draws the party's way from one event to the next. */
export function drawEventPath(canvas: MapCanvas, from: MapPosition, to: MapPosition): void {
  L.polyline([canvas.point(from), canvas.point(to)], {
    weight: 2.5,
    opacity: 0.75,
    dashArray: "7, 5",
    interactive: false,
    className: "sc-event-path",
  }).addTo(canvas.events);
}

/** Marks where a new pin will be saved. */
export function drawNewPin(
  canvas: MapCanvas,
  position: MapPosition,
  kind: "location" | "event",
): void {
  L.circleMarker(canvas.point(position), {
    radius: kind === "location" ? 9 : 14,
    className: kind === "location" ? "sc-location-draft" : "sc-event-draft",
  }).addTo(canvas.locations);
}

function drawMarker(
  canvas: MapCanvas,
  layer: L.LayerGroup,
  entry: MapPosition & { readonly key: string; readonly name: string },
  behavior: MarkerBehavior,
  look: {
    readonly icon: {
      readonly html: HTMLElement;
      readonly className: string;
      readonly size: number;
    };
    readonly data: string;
    readonly above?: boolean;
  },
): void {
  const { html, className, size } = look.icon;
  const marker = L.marker(canvas.point(behavior.moved ?? entry), {
    icon: L.divIcon({
      html,
      className,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    }),
    title: entry.name,
    alt: entry.name,
    keyboard: true,
    draggable: behavior.draggable,
    ...(look.above ? { zIndexOffset: 500 } : {}),
  }).addTo(layer);
  marker.getElement()?.setAttribute(look.data, entry.key);
  const tooltip = document.createElement("span");
  tooltip.textContent = entry.name;
  marker.bindTooltip(tooltip);
  marker.on("click", behavior.open);
  // Leaflet makes divIcon markers focusable; custom click actions still need key activation.
  marker.on("keydown", (event: L.LeafletKeyboardEvent) => {
    if (event.originalEvent.key === "Enter" || event.originalEvent.key === " ") {
      L.DomEvent.stop(event.originalEvent);
      behavior.open();
    }
  });
  marker.on("dragstart", () => behavior.dragStarted(marker));
  marker.on("dragend", () => behavior.dropped(canvas.position(marker.getLatLng())));
}
