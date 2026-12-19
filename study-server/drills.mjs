import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export const DRILL_SCHEMA_VERSION = 1;

const DRILL_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

function invalid(message) {
  return new Error(`invalid drill deck: ${message}`);
}

export function validateDrillDeck(deck) {
  if (!deck || typeof deck !== 'object') throw invalid('root must be an object');
  if (deck.schemaVersion !== DRILL_SCHEMA_VERSION) {
    throw invalid(`unsupported schemaVersion ${String(deck.schemaVersion)}`);
  }
  if (typeof deck.id !== 'string' || !DRILL_ID_PATTERN.test(deck.id)) throw invalid('bad id');
  if (typeof deck.title !== 'string' || !deck.title.trim()) throw invalid('missing title');
  if (!Array.isArray(deck.spots) || deck.spots.length === 0) throw invalid('missing spots');
  if (!deck.solver || typeof deck.solver.version !== 'string') throw invalid('missing solver.version');

  for (const spot of deck.spots) {
    if (!spot || typeof spot !== 'object') throw invalid('spot must be an object');
    if (typeof spot.id !== 'string') throw invalid('spot.id missing');
    if (!Array.isArray(spot.actions) || spot.actions.length === 0) throw invalid(`${spot.id}: actions missing`);
    if (!Array.isArray(spot.hands) || spot.hands.length !== 169) throw invalid(`${spot.id}: expected 169 hands`);
    for (const hand of spot.hands) {
      if (typeof hand.hand !== 'string') throw invalid(`${spot.id}: hand label missing`);
      if (!Array.isArray(hand.frequencies) || hand.frequencies.length !== spot.actions.length) {
        throw invalid(`${spot.id}/${hand.hand}: frequency count mismatch`);
      }
      if (!Array.isArray(hand.evs) || hand.evs.length !== spot.actions.length) {
        throw invalid(`${spot.id}/${hand.hand}: EV count mismatch`);
      }
      for (const value of hand.frequencies) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
          throw invalid(`${spot.id}/${hand.hand}: bad frequency`);
        }
      }
      for (const value of hand.evs) {
        if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) {
          throw invalid(`${spot.id}/${hand.hand}: bad EV`);
        }
      }
    }
  }

  return deck;
}

export function drillSummary(deck) {
  return {
    id: deck.id,
    title: deck.title,
    subtitle: deck.subtitle ?? '',
    description: deck.description ?? '',
    stackBB: deck.stackBB,
    anteBB: deck.anteBB,
    payouts: Array.isArray(deck.payouts) ? deck.payouts : [],
    positions: Array.isArray(deck.positions) ? deck.positions : [],
    treeNote: deck.treeNote ?? '',
    modelNote: deck.modelNote ?? '',
    spotCount: deck.spots.length,
    questionCount: deck.spots.reduce((total, spot) => total + spot.hands.length, 0),
    solverVersion: deck.solver.version,
    solverServerLevel: deck.solver.serverLevel ?? null,
    solvedAt: deck.solvedAt ?? null,
    gapTotal: deck.solver.gapTotal ?? null,
    targetGap: deck.solver.targetGap ?? null,
    stopReason: deck.solver.stopReason ?? null,
    order: deck.order ?? 0,
  };
}

/**
 * Load the fixed preflop drill decks from disk. Decks are written by
 * `npm run build:drills`; the server never builds them during a request.
 */
export function createDrillLibrary(directory) {
  const root = resolve(directory);

  async function readDeck(id) {
    if (!DRILL_ID_PATTERN.test(id)) return null;
    let text;
    try {
      text = await readFile(join(root, `${id}.json`), 'utf8');
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
    return validateDrillDeck(JSON.parse(text));
  }

  return {
    async list() {
      let names;
      try {
        names = await readdir(root);
      } catch (error) {
        if (error?.code === 'ENOENT') return [];
        throw error;
      }
      const decks = [];
      for (const name of names.filter((entry) => entry.endsWith('.json')).sort()) {
        const deck = await readDeck(name.slice(0, -'.json'.length));
        if (deck) decks.push(deck);
      }
      return decks.map(drillSummary);
    },

    async get(id) {
      if (typeof id !== 'string' || !DRILL_ID_PATTERN.test(id)) return null;
      const deck = await readDeck(id);
      return deck ?? null;
    },
  };
}
