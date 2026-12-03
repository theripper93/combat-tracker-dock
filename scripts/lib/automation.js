import { MODULE_ID } from "../main.js";

const SYSTEM_ABSTRACTION_ID = "ripper-system-abstraction";
const healthDefeated = new Map();
const starting = new Set();
const ending = new Set();

function isEnabled(setting) {
    return game.users.activeGM?.isSelf && game.settings.get(MODULE_ID, setting);
}

function getSystemAbstraction() {
    const module = game.modules.get(SYSTEM_ABSTRACTION_ID);
    return module?.active ? module.API : null;
}

function isHealthDefeated(actor) {
    const api = getSystemAbstraction();
    if (!api || !actor) return null;
    const percent = api.health?.getPercent(actor) ?? null;
    return percent === null ? null : percent <= 0;
}

function trackCombatant(combatant) {
    if (!combatant.actor) return;
    const defeated = isHealthDefeated(combatant.actor);
    if (defeated !== null) healthDefeated.set(combatant.actor.uuid, defeated);
}

async function setDefeated(combatant, defeated) {
    if (combatant.isDefeated === defeated) return;
    await combatant.update({ defeated });
    await combatant.actor?.toggleStatusEffect(CONFIG.specialStatusEffects.DEFEATED, { overlay: true, active: defeated });
}

function onUpdateActor(actor) {
    const defeated = isHealthDefeated(actor);
    if (defeated === null) return;
    const previous = healthDefeated.get(actor.uuid) ?? false;
    healthDefeated.set(actor.uuid, defeated);
    if (previous === defeated || !isEnabled("autoDefeated")) return;
    for (const combat of game.combats) {
        for (const combatant of combat.combatants) {
            if (combatant.actor === actor && !combatant.hasPlayerOwner) setDefeated(combatant, defeated);
        }
    }
}

async function checkStart(combat) {
    if (!combat || combat.started || starting.has(combat.id) || !isEnabled("autoStartCombat")) return;
    const combatants = combat.combatants.filter((c) => !c.isDefeated);
    if (!combatants.length || combatants.some((c) => c.initiative === null)) return;
    starting.add(combat.id);
    try {
        await combat.startCombat();
    } finally {
        starting.delete(combat.id);
    }
}

async function checkEnd(combat) {
    if (!combat?.started || ending.has(combat.id) || !isEnabled("autoEndCombat")) return;
    const combatants = combat.combatants.filter((c) => !c.hasPlayerOwner);
    if (!combatants.length || combatants.some((c) => !c.isDefeated)) return;
    ending.add(combat.id);
    try {
        await combat.endCombat();
    } finally {
        ending.delete(combat.id);
    }
}

function onUpdateCombatant(combatant, changes) {
    if ("initiative" in changes) checkStart(combatant.combat);
    if (changes.defeated) checkEnd(combatant.combat);
}

function onCreateActiveEffect(effect) {
    const actor = effect.parent;
    if (!(actor instanceof Actor) || !effect.statuses.has(CONFIG.specialStatusEffects.DEFEATED)) return;
    for (const combat of game.combats) {
        if (combat.combatants.some((c) => c.actor === actor)) checkEnd(combat);
    }
}

export function registerRequirements() {
    Hooks.once(`${SYSTEM_ABSTRACTION_ID}.registerRequirements`, (requirements) => {
        const reason = game.i18n.localize(`${MODULE_ID}.requirements.autoDefeated`);
        requirements.register(MODULE_ID, [
            { id: "health.current", optional: true, reason },
            { id: "health.maximum", optional: true, reason },
        ]);
    });
}

export function registerAutomation() {
    for (const combat of game.combats) combat.combatants.forEach(trackCombatant);
    Hooks.on("createCombatant", trackCombatant);
    Hooks.on("updateActor", onUpdateActor);
    Hooks.on("updateCombatant", onUpdateCombatant);
    Hooks.on("createActiveEffect", onCreateActiveEffect);
}
