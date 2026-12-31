import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

/** The homebrew publish planner, loaded from the package's own browser code. */
export interface HomebrewModel {
  planPublish(
    sets: unknown[],
    items: unknown[],
    published: Map<string, unknown>,
    meta: unknown,
    now: number,
    subclasses: unknown[],
    publishedSubclasses: Map<string, unknown>,
    feats: unknown[],
    publishedFeats: Map<string, unknown>,
    spells: unknown[],
    publishedSpells: Map<string, unknown>,
    species: unknown[],
    publishedSpecies: Map<string, unknown>,
    backgrounds: unknown[],
    publishedBackgrounds: Map<string, unknown>,
    creatures: unknown[],
    publishedCreatures: Map<string, unknown>,
  ): {
    problems: unknown[];
    mutations: {
      dataId: string;
      key: string;
      expectedRevision: number;
      value?: unknown;
      operation: string;
    }[];
  };
  parsePublished(value: unknown): unknown;
  parsePublishedSubclass(value: unknown): unknown;
  parsePublishedFeat(value: unknown): unknown;
  parsePublishedSpell(value: unknown): unknown;
  parsePublishedSpecies(value: unknown): unknown;
  parsePublishedBackground(value: unknown): unknown;
  parsePublishedCreature(value: unknown): unknown;
}

/** The files of a package ZIP by name. */
function packageFiles(archive: Buffer): Record<string, string | Buffer> {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0);
  const count = archive.readUInt16LE(end + 10),
    files: Record<string, string | Buffer> = Object.create(null);
  let cursor = archive.readUInt32LE(end + 16),
    expanded = 0;
  assert.ok(count < 1000);
  for (let i = 0; i < count; i++) {
    assert.equal(archive.readUInt32LE(cursor), 0x02014b50);
    const method = archive.readUInt16LE(cursor + 10),
      compressed = archive.readUInt32LE(cursor + 20);
    const nameSize = archive.readUInt16LE(cursor + 28),
      extra = archive.readUInt16LE(cursor + 30),
      comment = archive.readUInt16LE(cursor + 32);
    const local = archive.readUInt32LE(cursor + 42),
      name = archive.subarray(cursor + 46, cursor + 46 + nameSize).toString();
    assert.equal(archive.readUInt32LE(local), 0x04034b50);
    assert.ok(method === 0 || method === 8);
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const compressedBody = archive.subarray(start, start + compressed);
    const body =
      method === 8
        ? inflateRawSync(compressedBody, { maxOutputLength: 32 * 1024 * 1024 })
        : compressedBody;
    expanded += body.length;
    assert.ok(expanded < 64 * 1024 * 1024);
    files[name] = body;
    cursor += 46 + nameSize + extra + comment;
  }
  return files;
}

/**
 * Publishing runs in the browser, so the test drives the same planner the
 * Homebrew page uses: the archive's web/ modules, written out and imported.
 */
export async function homebrewModel(archive: Buffer, directory: string): Promise<HomebrewModel> {
  const files = packageFiles(archive);
  for (const [name, body] of Object.entries(files)) {
    if (!name.startsWith("web/") || !name.endsWith(".js")) continue;
    const target = resolve(directory, name);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body);
  }
  return (await import(pathToFileURL(resolve(directory, "web/model.js")).href)) as HomebrewModel;
}

/**
 * A dnd-homebrew import: one item set and 14 items covering effects, grants
 * and a magic weapon.
 * It copies addon-dnd-homebrew's docs/examples/sample-items.json; the import
 * format is that add-on's public contract, so a change there shows up here.
 */
export const homebrewSample = {
  format: "dnd-homebrew",
  schemaVersion: 1,
  mode: "merge",
  sets: [
    {
      id: "runestones",
      name: "Runestones",
      namePrefix: "Runestone",
      itemType: "Wondrous Item",
      rarity: "Uncommon",
      bodyPlacements: ["other"],
      tags: ["stone"],
      description:
        "A palm-sized stone carved with one glowing rune. It works while you carry it in a hand, a pouch or on a cord.",
      curse: "",
      playerVisible: true,
      weightLb: 0.5,
      condition: {
        id: "rune-bound",
        name: "Rune-Bound",
        summary:
          "Level 3 or more: faint runes glow on your skin, and you have Disadvantage on Dexterity (Stealth) checks in darkness.",
      },
    },
  ],
  items: [
    {
      id: "ward",
      setId: "runestones",
      name: "Ward",
      text: "You gain a +1 bonus to Armor Class.",
      characterEffects: [
        {
          target: "armorClass",
          mode: "add",
          value: 1,
        },
      ],
    },
    {
      id: "lore",
      setId: "runestones",
      name: "Lore",
      text: "Your Intelligence score increases by 1, to a maximum of 20.",
      characterEffects: [
        {
          target: "abilityScore",
          key: "INT",
          mode: "add",
          value: 1,
        },
        {
          target: "abilityScore",
          key: "INT",
          mode: "maximum",
          value: 20,
        },
      ],
    },
    {
      id: "clarity",
      setId: "runestones",
      name: "Clarity",
      text: "You gain proficiency in the Insight skill.",
      characterEffects: [
        {
          target: "proficiency",
          key: "insight",
          mode: "set",
          value: 1,
        },
      ],
    },
    {
      id: "vigor",
      setId: "runestones",
      name: "Vigor",
      text: "Your Hit Point maximum increases by 5.",
      characterEffects: [
        {
          target: "maxHp",
          mode: "add",
          value: 5,
        },
      ],
    },
    {
      id: "fortune",
      setId: "runestones",
      name: "Fortune",
      text: "Once per Long Rest, you can reroll a D20 Test. You must use the new roll.",
      grants: {
        resources: [
          {
            key: "uses",
            name: "Fortune",
            fixed: 1,
            recharge: "long",
          },
        ],
      },
    },
    {
      id: "endurance",
      setId: "runestones",
      name: "Endurance",
      text: "You have Advantage on Death Saving Throws.",
      grants: {
        advantages: [
          {
            on: "deathSave",
          },
        ],
      },
    },
    {
      id: "calm",
      setId: "runestones",
      name: "Calm",
      text: "You have Advantage on Wisdom saving throws to resist the Charmed condition.",
      grants: {
        advantages: [
          {
            on: "save",
            abilities: ["WIS"],
            when: "to resist the Charmed condition",
          },
        ],
      },
    },
    {
      id: "blessing",
      setId: "runestones",
      name: "Blessing",
      text: "Once per Long Rest, you can cast *Bless* without a spell slot. Intelligence, Wisdom or Charisma is your spellcasting ability for it (choose when you first carry the stone).",
      grants: {
        resources: [
          {
            key: "uses",
            name: "Blessing",
            fixed: 1,
            recharge: "long",
          },
        ],
        spells: [
          {
            ids: ["bless"],
            resource: "uses",
          },
        ],
        castingAbility: {
          id: "casting",
          choose: ["INT", "WIS", "CHA"],
        },
      },
    },
    {
      id: "night-eye",
      setId: "runestones",
      name: "Night Eye",
      text: "While you stand in darkness, you have Darkvision with a range of 60 feet, or the range of your Darkvision increases by 30 feet.",
      grants: {
        activations: [
          {
            id: "in-darkness",
            name: "In darkness",
            modifiers: [
              {
                target: "senseBonus",
                key: "darkvision",
                add: 30,
              },
              {
                target: "sense",
                key: "darkvision",
                value: 60,
              },
            ],
          },
        ],
      },
    },
    {
      id: "flame-ward",
      setId: "runestones",
      name: "Flame Ward",
      text: "You have Resistance to Fire damage.",
      grants: {
        resistances: ["fire"],
      },
    },
    {
      id: "echo",
      setId: "runestones",
      name: "Echo",
      text: "The stone hums softly whenever a creature within 10 feet of you tells a deliberate lie. The DM decides what you notice.",
    },
    {
      id: "lantern-of-embers",
      name: "Lantern of Embers",
      text: "While attuned to the lantern, you know one Wizard cantrip of your choice; Intelligence is your spellcasting ability for it.\n\nAs a Bonus Action you can make the flame burn blue or return it to orange. While it burns blue, you have Resistance to Cold damage.",
      overrides: {
        rarity: "Rare",
        attunement: true,
        weightLb: 2,
      },
      attunementPrerequisites: {
        any: [
          {
            classes: {
              sorcerer: 1,
            },
          },
          {
            classes: {
              wizard: 1,
            },
          },
        ],
      },
      tags: ["light-source"],
      grants: {
        spells: [
          {
            id: "cantrip",
            choose: 1,
            spellLevel: 0,
            from: {
              class: ["wizard"],
            },
          },
        ],
        castingAbility: {
          fixed: "INT",
        },
        activations: [
          {
            id: "blue-flame",
            name: "Blue flame",
            modifiers: [
              {
                target: "resistance",
                value: "cold",
              },
            ],
          },
        ],
      },
    },
    {
      id: "bottomless-satchel",
      name: "Bottomless Satchel",
      text: "The satchel holds up to 100 pounds of gear, which weighs nothing while it is inside.",
      overrides: {
        rarity: "Uncommon",
        weightLb: 1,
      },
      container: {
        capacityLb: 100,
        weightless: true,
      },
    },
    {
      id: "plus-one-longsword",
      name: "+1 Longsword",
      text: "You have a +1 bonus to attack rolls and damage rolls made with this magic weapon.",
      overrides: { itemType: "Weapon (Longsword)", rarity: "Uncommon" },
      baseItem: { kind: "weapon", ids: ["longsword"], bonus: 1 },
    },
  ],
};

/**
 * A dnd-homebrew import with two spellcasting foci: a wand with its own +1 to
 * +3 for spell attacks, and a quarterstaff whose +1 to +3 also raises a
 * wizard's spell attacks and save DCs.
 */
export const homebrewFocusSample = {
  format: "dnd-homebrew",
  schemaVersion: 1,
  mode: "merge",
  sets: [],
  items: [
    {
      id: "wand-of-sparks",
      name: "Wand of Sparks",
      text: "While holding this wand, you have a bonus to spell attack rolls.",
      overrides: { itemType: "Wand", rarity: "Uncommon" },
      spellcastingFocus: { appliesTo: ["spellAttack"], bonus: [1, 2, 3] },
    },
    {
      id: "grove-staff",
      name: "Grove Staff",
      text: "This staff's bonus also applies to your wizard spell attack rolls and spell save DC.",
      overrides: { itemType: "Staff", rarity: "Rare" },
      baseItem: { kind: "weapon", ids: ["quarterstaff"], bonus: [1, 2, 3] },
      spellcastingFocus: { appliesTo: ["spellAttack", "spellSaveDC"], classes: ["wizard"] },
    },
  ],
};

/**
 * A dnd-homebrew import with one fighter subclass: a skill, extra Hit Points,
 * a pool of uses, a toggle that spends one, and a level 7 feature.
 * It copies addon-dnd-homebrew's docs/examples/sample-subclass.json.
 */
export const homebrewSubclassSample = {
  format: "dnd-homebrew",
  schemaVersion: 1,
  mode: "merge",
  sets: [],
  items: [],
  subclasses: [
    {
      id: "banner-warden",
      name: "Banner Warden",
      classId: "fighter",
      subclassLevel: 3,
      excerpt: "A standard-bearer who rallies allies and holds the line.",
      text: "Banner Wardens carry their company's colors into battle. Where the banner stands, the line holds.",
      classResources: [
        {
          key: "rallying-cries",
          name: "Rallying Cries",
          fixed: 1,
          proficiencyBonus: true,
          recharge: "long",
        },
      ],
      tableColumns: [
        {
          key: "banner-die",
          name: "Banner Die",
          progression: [
            {
              level: 3,
              value: "1d6",
            },
            {
              level: 10,
              value: "1d8",
            },
            {
              level: 18,
              value: "1d10",
            },
          ],
        },
      ],
      features: [
        {
          id: "colors-of-the-company",
          level: 3,
          name: "Colors of the Company",
          excerpt: "Proficiency in Persuasion; Advantage on saves against being Frightened.",
          text: "You gain proficiency in the Persuasion skill, and you have Advantage on saving throws you make to avoid or end the Frightened condition.",
          grants: {
            skills: ["persuasion"],
            advantages: [
              {
                on: "save",
                when: "to avoid or end the Frightened condition",
              },
            ],
          },
        },
        {
          id: "stalwart-bearer",
          level: 3,
          name: "Stalwart Bearer",
          excerpt: "+1 Hit Point maximum per Fighter level.",
          text: "Your Hit Point maximum increases by 1 for each Fighter level you have.",
          grants: {
            hpPerClassLevel: 1,
          },
        },
        {
          id: "raise-the-banner",
          level: 3,
          name: "Raise the Banner",
          excerpt: "Bonus Action, 1 Rallying Cry: +1 AC and +10 feet of Speed until you lower it.",
          text: "As a Bonus Action, you can expend one use of Rallying Cries to raise your banner. While it is raised, you gain a +1 bonus to Armor Class and your Speed increases by 10 feet.",
          grants: {
            activations: [
              {
                id: "raise-the-banner",
                name: "Raise the Banner",
                resource: "rallying-cries",
                modifiers: [
                  {
                    target: "armorClass",
                    add: 1,
                  },
                  {
                    target: "speed",
                    add: 10,
                  },
                ],
              },
            ],
          },
        },
        {
          id: "unbroken-line",
          level: 7,
          name: "Unbroken Line",
          excerpt: "Resistance to Psychic damage.",
          text: "You have Resistance to Psychic damage.",
          grants: {
            resistances: ["psychic"],
          },
        },
      ],
    },
  ],
};

/**
 * A dnd-homebrew import with one feat of each category: an origin feat that
 * adds Hit Points, a general half-feat with an always-prepared spell, a
 * fighting style and an epic boon with resistances behind a level 19
 * prerequisite. It copies addon-dnd-homebrew's docs/examples/sample-feats.json.
 */
export const homebrewFeatSample = {
  format: "dnd-homebrew",
  schemaVersion: 1,
  mode: "merge",
  sets: [],
  items: [],
  feats: [
    {
      id: "hearthborn",
      name: "Hearthborn",
      category: "origin",
      excerpt: "Hit Point maximum +1 per character level.",
      text: "You grew up beside a forge and shrug off hardship.\n\n**Hardy.** Your Hit Point maximum increases by 1 for each character level you have.",
      grants: {
        hpPerLevel: 1,
      },
    },
    {
      id: "storm-touched",
      name: "Storm Touched",
      category: "general",
      prerequisites: {
        level: 4,
        any: [
          {
            abilities: {
              INT: 13,
            },
          },
          {
            abilities: {
              WIS: 13,
            },
          },
        ],
      },
      excerpt:
        "Int or Wis +1 (max 20). Thunderwave always prepared, once per Long Rest without a slot.",
      text: "Lightning answers you.\n\n**Ability Score Increase.** Increase your Intelligence or Wisdom score by 1, to a maximum of 20.\n\n**Thunder Step.** You always have Thunderwave prepared. You can cast it once without a spell slot, and you regain that use when you finish a Long Rest. Its spellcasting ability is the ability increased by this feat.",
      grants: {
        abilityScoreIncrease: {
          choose: 1,
          amount: 1,
          from: ["INT", "WIS"],
        },
        castingAbility: {
          fromAbilityScoreIncrease: true,
        },
        spells: [
          {
            level: 1,
            ids: ["thunderwave"],
            alwaysPrepared: true,
            free: "1/long",
          },
        ],
      },
    },
    {
      id: "shieldwall",
      name: "Shieldwall",
      category: "fightingStyle",
      prerequisites: {
        any: [
          {
            feature: "fighter-fighting-style",
          },
          {
            feature: "paladin-fighting-style",
          },
          {
            feature: "ranger-fighting-style",
          },
        ],
      },
      excerpt: "+1 Armor Class while wearing Medium or Heavy armor.",
      text: "While you are wearing Medium or Heavy armor, you gain a +1 bonus to Armor Class.",
      grants: {
        acBonuses: [
          {
            add: 1,
            requires: {
              armorTypes: ["medium", "heavy"],
            },
          },
        ],
      },
    },
    {
      id: "boon-of-the-tempest",
      name: "Boon of the Tempest",
      category: "epicBoon",
      prerequisites: {
        level: 19,
      },
      excerpt: "One ability score +1 (max 30). Resistance to Lightning and Thunder damage.",
      text: "The storm is yours.\n\n**Ability Score Increase.** Increase one ability score of your choice by 1, to a maximum of 30.\n\n**Eye of the Storm.** You have Resistance to Lightning and Thunder damage.",
      grants: {
        abilityScoreIncrease: {
          choose: 1,
          amount: 1,
          from: ["STR", "DEX", "CON", "INT", "WIS", "CHA"],
          cap: 30,
        },
        resistances: ["lightning", "thunder"],
      },
    },
  ],
};

/**
 * A dnd-homebrew import with three spells: a level 1 sorcerer and wizard
 * spell, a cleric and druid concentration cantrip and a bard and wizard ritual.
 * It copies addon-dnd-homebrew's docs/examples/sample-spells.json.
 */
export const homebrewSpellSample = {
  format: "dnd-homebrew",
  schemaVersion: 1,
  mode: "merge",
  sets: [],
  items: [],
  spells: [
    {
      id: "ember-lance",
      name: "Ember Lance",
      level: 1,
      school: "Evocation",
      classes: ["sorcerer", "wizard"],
      castingTime: "Action",
      range: "60 feet",
      components: ["V", "S", "M"],
      material: "a shard of obsidian",
      duration: "Instantaneous",
      text: "A lance of embers streaks toward a creature within range. Make a ranged spell attack against the target. On a hit, the target takes 3d8 Fire damage.\n\n**Using a Higher-Level Spell Slot.** The damage increases by 1d8 for each spell slot level above 1.",
    },
    {
      id: "hearth-ward",
      name: "Hearth Ward",
      level: 0,
      school: "Abjuration",
      classes: ["cleric", "druid"],
      concentration: true,
      castingTime: "Bonus Action",
      range: "Touch",
      components: ["V", "S"],
      duration: "Concentration, up to 1 minute",
      text: "A willing creature you touch gains a +1 bonus to Armor Class until the spell ends.",
    },
    {
      id: "whispered-map",
      name: "Whispered Map",
      level: 2,
      school: "Divination",
      classes: ["bard", "wizard"],
      ritual: true,
      castingTime: "10 minutes",
      range: "Self",
      components: ["V", "S", "M"],
      material: "a map drawn in your own hand",
      duration: "1 hour",
      text: "You whisper the name of a place you have visited within 1 mile, and the map shows you the shortest safe way there. The way updates as you travel until the spell ends.",
    },
  ],
};

/**
 * A dnd-homebrew import with two species: Emberkin, with a size choice, two
 * lineages and a tool choice, and Mossfolk, with a use and a toggle.
 * It copies addon-dnd-homebrew's docs/examples/sample-species.json.
 */
export const homebrewSpeciesSample = {
  format: "dnd-homebrew",
  schemaVersion: 1,
  mode: "merge",
  sets: [],
  items: [],
  species: [
    {
      id: "emberkin",
      name: "Emberkin",
      sizes: ["Medium", "Small"],
      speeds: {
        climb: "speed",
      },
      darkvision: 60,
      resistances: ["fire"],
      traits: [
        {
          name: "Ember Blood",
          text: "You have Resistance to Fire damage.",
        },
        {
          name: "Kindled Step",
          text: "You have a Climb Speed equal to your Speed.",
        },
        {
          name: "Forge Sense",
          text: "You have proficiency in the Perception skill and with one of Smith's Tools or Glassblower's Tools.",
        },
      ],
      lineages: [
        {
          id: "cinder",
          name: "Cinder",
          text: "You know the Fire Bolt cantrip. Intelligence, Wisdom or Charisma is your spellcasting ability for it (choose when you select this lineage).",
          grants: {
            castingAbility: {
              id: "cinder-casting",
              choose: ["INT", "WIS", "CHA"],
            },
            spells: [
              {
                level: 1,
                ids: ["fire-bolt"],
                alwaysPrepared: true,
              },
            ],
          },
        },
        {
          id: "hearth",
          name: "Hearth",
          text: "Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level.",
          grants: {
            hpPerLevel: 1,
          },
        },
      ],
      grants: {
        skills: ["perception"],
        choices: [
          {
            id: "craft",
            prompt: "Forge Sense tool",
            type: "toolProficiency",
            count: 1,
            from: ["smiths-tools", "glassblowers-tools"],
          },
        ],
      },
      text: "Emberkin carry a spark of the forge in their blood. Their skin is warm to the touch, and their eyes glow like banked coals in the dark.",
    },
    {
      id: "mossfolk",
      name: "Mossfolk",
      creatureType: "Plant",
      sizes: ["Small"],
      speed: 25,
      resistances: ["poison"],
      traits: [
        {
          name: "Rooted",
          text: "You have Resistance to Poison damage.",
        },
        {
          name: "Bloom",
          text: "As a Bonus Action, you sense through the earth: you gain Tremorsense with a range of 30 feet for 10 minutes. You can use this trait a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.",
        },
      ],
      grants: {
        resources: [
          {
            key: "mossfolk-bloom",
            name: "Bloom",
            proficiencyBonus: true,
            recharge: "long",
          },
        ],
        activations: [
          {
            id: "mossfolk-bloom",
            name: "Bloom",
            resource: {
              key: "mossfolk-bloom",
            },
            modifiers: [
              {
                key: "tremorsense",
                target: "sense",
                value: 30,
              },
            ],
          },
        ],
      },
      text: "Mossfolk grow from the damp roots of old forests and walk where the moss leads them.",
    },
  ],
};

/**
 * A dnd-homebrew import with two backgrounds: Lamplighter, with Magic Initiate
 * and its wizard list preset, and Hearth Warden, with the sample feats'
 * Hearthborn and a tool choice.
 * It copies addon-dnd-homebrew's docs/examples/sample-backgrounds.json.
 */
export const homebrewBackgroundSample = {
  format: "dnd-homebrew",
  schemaVersion: 1,
  mode: "merge",
  sets: [],
  items: [],
  backgrounds: [
    {
      id: "lamplighter",
      name: "Lamplighter",
      abilityScores: ["DEX", "INT", "WIS"],
      originFeat: "magic-initiate",
      originFeatChoices: {
        "spell-list": "wizard",
      },
      skillProficiencies: ["investigation", "perception"],
      tools: ["tinkers-tools"],
      equipment:
        "Choose A or B: (A) Lantern, Oil (2 flasks), Tinker's Tools, Traveler's Clothes, 12 GP; or (B) 50 GP",
      text: "You kept a city's lamps burning through the long nights, and learned what moves in the dark between them.",
    },
    {
      id: "hearth-warden",
      name: "Hearth Warden",
      abilityScores: ["STR", "CON", "WIS"],
      originFeat: "hb.hearthborn",
      skillProficiencies: ["athletics", "survival"],
      tools: ["brewers-supplies", "carpenters-tools", "cooks-utensils"],
      equipment:
        "Choose A or B: (A) Cook's Utensils, Blanket, Traveler's Clothes, 14 GP; or (B) 50 GP",
      grants: {
        languages: ["dwarvish"],
      },
      text: "You tended the common hearth of a mountain hold, where every traveler was fed and every quarrel settled by the fire.",
    },
  ],
};

/** A creature with two stat blocks players see, and one only the DM does: sample-creatures.json. */
export const homebrewCreatureSample = {
  format: "dnd-homebrew",
  schemaVersion: 1,
  mode: "merge",
  sets: [],
  items: [],
  creatures: [
    {
      id: "mire-lanterns",
      name: "Mire Lanterns",
      playerVisible: true,
      blocks: [
        {
          id: "mire-lantern",
          name: "Mire Lantern",
          size: "Small",
          creatureType: "Fey",
          alignment: "Chaotic Neutral",
          ac: 13,
          hp: "10 (3d6)",
          speed: "5 ft., Fly 30 ft. (hover)",
          cr: "1/4",
          stats: {
            STR: 4,
            DEX: 16,
            CON: 10,
            INT: 9,
            WIS: 12,
            CHA: 13,
          },
          skills: "Stealth +5",
          resistances: "Lightning",
          immunities: "Poison; Poisoned, Prone",
          senses: "Darkvision 60 ft.; Passive Perception 11",
          languages: "Sylvan",
          text: "### Traits\n\n**Luring Glow.** The lantern sheds Bright Light in a 10-foot radius and Dim Light for an additional 10 feet.\n\n### Actions\n\n**Spark.** *Melee Attack Roll:* +5, reach 5 ft. *Hit:* 5 (1d4 + 3) Lightning damage.",
        },
        {
          id: "elder",
          name: "Elder Mire Lantern",
          size: "Small",
          creatureType: "Fey",
          alignment: "Chaotic Neutral",
          ac: 15,
          hp: "45 (10d6 + 10)",
          speed: "5 ft., Fly 30 ft. (hover)",
          cr: "3",
          stats: {
            STR: 4,
            DEX: 16,
            CON: 12,
            INT: 9,
            WIS: 13,
            CHA: 16,
          },
          skills: "Stealth +5",
          resistances: "Lightning",
          immunities: "Poison; Poisoned, Prone",
          senses: "Darkvision 60 ft.; Passive Perception 11",
          languages: "Sylvan",
          text: "### Traits\n\n**Luring Glow.** The lantern sheds Bright Light in a 10-foot radius and Dim Light for an additional 10 feet.\n\n### Actions\n\n**Spark.** *Melee Attack Roll:* +5, reach 5 ft. *Hit:* 5 (1d4 + 3) Lightning damage.\n\n**Drowning Light (Recharge 5–6).** *Wisdom Saving Throw:* DC 13, each creature in a 15-foot Cone. *Failure:* The target has the Charmed condition until the end of its next turn.",
          savingThrows: "Dex +5, Wis +3",
        },
      ],
    },
    {
      id: "clockwork-heron",
      name: "Clockwork Heron",
      blocks: [
        {
          id: "clockwork-heron",
          name: "Clockwork Heron",
          size: "Large",
          creatureType: "Construct",
          alignment: "Unaligned",
          ac: 16,
          hp: "52 (7d10 + 14)",
          speed: "40 ft.",
          cr: "2",
          stats: {
            STR: 16,
            DEX: 12,
            CON: 14,
            INT: 3,
            WIS: 10,
            CHA: 1,
          },
          text: "### Actions\n\n**Beak.** *Melee Attack Roll:* +5, reach 10 ft. *Hit:* 12 (2d8 + 3) Piercing damage.",
        },
      ],
    },
  ],
};
