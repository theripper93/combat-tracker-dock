import { MODULE_ID } from "../main.js";

export function getCustomResources() {
    return game.settings.get(MODULE_ID, "customResources") ?? [];
}

function mergeAttributes(...lists) {
    const bar = new Map();
    const value = new Map();
    for (const attributes of lists) {
        attributes.bar.forEach((a) => bar.set(a.join("."), a));
        attributes.value.forEach((a) => value.set(a.join("."), a));
    }
    return { bar: Array.from(bar.values()), value: Array.from(value.values()) };
}

export function getActorsTrackedAttributes() {
    return mergeAttributes(...game.actors.map((actor) => TokenDocument.implementation.getTrackedAttributes(actor.system)));
}

function getSystemTrackedAttributes() {
    try {
        return TokenDocument.implementation.getTrackedAttributes();
    } catch {
        return { bar: [], value: [] };
    }
}

export function getTrackedAttributes(includeActors = false) {
    const attributes = getSystemTrackedAttributes();
    if (includeActors) return mergeAttributes(attributes, getActorsTrackedAttributes());
    if (!attributes.bar.length && !attributes.value.length) return getActorsTrackedAttributes();
    return attributes;
}

export function getCustomResourceChoices(barsOnly = false) {
    const group = game.i18n.localize(`${MODULE_ID}.customResources.group`);
    return getCustomResources()
        .filter((r) => r.attr && (!barsOnly || r.max))
        .map((r) => ({ group, value: r.attr, label: r.label || r.attr }));
}

export function getResourceChoices({ barsOnly = false, includeActors = false, includeCustom = true } = {}) {
    const attributes = getTrackedAttributes(includeActors);
    attributes.bar.forEach((a) => a.push("value"));
    const choices = TokenDocument.implementation.getTrackedAttributeChoices(barsOnly ? { bar: attributes.bar, value: [] } : attributes);
    if (includeCustom) choices.push(...getCustomResourceChoices(barsOnly));
    return choices;
}

export function addCoreResourceChoices(html) {
    const select = html.querySelector(`select[name="core.combatTrackerConfig.resource"]`);
    if (!select) return;
    const system = getSystemTrackedAttributes();
    const isFallback = !system.bar.length && !system.value.length;
    const choices = isFallback ? getResourceChoices() : getCustomResourceChoices();
    select.insertAdjacentHTML("beforeend", Handlebars.compile("{{selectOptions options}}")({ options: choices }));
    const value = game.settings.get("core", "combatTrackerConfig").resource;
    const selected = Array.from(select.options).findLast((o) => o.value === value);
    if (selected) selected.selected = true;
}

export function getCustomBar(resource) {
    return getCustomResources().find((r) => r.attr && r.attr === resource && r.max);
}

export function getCustomBarMax(actor, customBar) {
    if (Number.isNumeric(customBar.max)) return Number(customBar.max);
    return foundry.utils.getProperty(actor.system, customBar.max);
}
