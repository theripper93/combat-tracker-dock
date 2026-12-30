import { MODULE_ID } from "../main.js";
import { AddEvent } from "./AddEvent.js";
import { animateLayout } from "./DockAnimator.js";
import { DockDragReorder } from "./DockDragReorder.js";
import { HandlebarsApplication, mergeClone, mergeObject } from "../lib/utils.js";

export class CombatDock extends HandlebarsApplication {
    constructor(combat) {
        super();
        ui.combatDock?.close();
        ui.combatDock = this;
        this.portraits = [];
        this.combat = combat ?? game.combat;
        this.hooks = [];
        this._playAnimation = true;
        this._currentPortraitSize = {
            max: parseInt(game.settings.get(MODULE_ID, "portraitSize")),
            aspect: game.settings.get(MODULE_ID, "portraitAspect"),
        };
        this.setHooks();
        this._onResize = () => this.autosize();
        window.addEventListener("resize", this._onResize);
        this._combatTrackerRefreshed = false;
    }

    static get DEFAULT_OPTIONS() {
        let options = mergeClone(super.DEFAULT_OPTIONS, {
            classes: ["hidden"],
            window: {
                title: "",
                icon: "fas fa-arrows-up-down-left-right",
                frame: false,
                positioned: false,
                minimizable: false,
                resizable: false,
                savePosition: true,
            },
            position: {
                width: "auto",
                height: "auto"
            }
        });
        if (game.settings.get(MODULE_ID, "direction") !== "rowDocked") {
            mergeObject(options, this.WINDOWED_DEFAULT_OPTIONS);
        }
        return options;
    }

    static get WINDOWED_DEFAULT_OPTIONS() {
        return {
            window: {
                frame: true,
                positioned: true,
                // savePosition: true,
                preventEscapeClose: true
            }
        }
    }

    get sortedCombatants() {
        const sorted = Array.from(this.combat.combatants.contents.sort(this.combat._sortCombatants));
        if (game.settings.get(MODULE_ID, "hideDefeated")) {
            return sorted.filter(c => !c.isDefeated);
        }
        return sorted;
    }

    get trueCarousel() {
        return game.settings.get(MODULE_ID, "carouselStyle") < 2;
    }

    get leftAligned() {
        return game.settings.get(MODULE_ID, "carouselStyle") == 1;
    }

    get autoFit() {
        return game.settings.get(MODULE_ID, "overflowStyle") == "autofit";
    }

    get isVertical() {
        return game.settings.get(MODULE_ID, "direction") == "columnFloat";
    }

    get isDocked() {
        return game.settings.get(MODULE_ID, "direction") == "rowDocked";
    }

    setHooks() {
        this.hooks = [
            {
                hook: "renderCombatTracker",
                fn: this._onRenderCombatTracker.bind(this),
            },
            {
                hook: "createCombatant",
                fn: () => this.reconcileCombatants(),
            },
            {
                hook: "deleteCombatant",
                fn: () => this.reconcileCombatants(),
            },
            {
                hook: "updateCombatant",
                fn: this.updateCombatant.bind(this),
            },
            {
                hook: "updateCombat",
                fn: this._onCombatTurn.bind(this),
            },
            {
                hook: "deleteCombat",
                fn: this._onDeleteCombat.bind(this),
            },
            {
                hook: "combatStart",
                fn: this._onCombatStart.bind(this),
            },
            {
                hook: "hoverToken",
                fn: this._onHoverToken.bind(this),
            },
        ];
        for (let hook of this.hooks) {
            hook.id = Hooks.on(hook.hook, hook.fn);
        }
    }

    removeHooks() {
        for (let hook of this.hooks) {
            Hooks.off(hook.hook, hook.id);
        }
    }

    _prepareContext(options) {
        const scroll = game.settings.get(MODULE_ID, "overflowStyle") === "scroll";
        const lessButtons = game.settings.get(MODULE_ID, "lessButtons");
        const reverseHeaderPosition = !this.isDocked && !this.isVertical;
        return {
            isGM: game.user.isGM,
            scroll,
            lessButtons,
            reverseHeaderPosition
        };
    }

    setupCombatants() {
        this.portraits = [];
        this.sortedCombatants.forEach((combatant) => this.portraits.push(new CONFIG.combatTrackerDock.CombatantPortrait(combatant)));
        const combatantsContainer = this.element.querySelector("#combatants");
        combatantsContainer.innerHTML = "";
        this.portraits.forEach((p) => combatantsContainer.appendChild(p.element));
        const isEven = this.portraits.length % 2 === 0;
        this.element.classList.toggle("even", isEven);
        this.setupSeparator();
        this.updateOrder();
        this.autosize();
        if (!this._combatTrackerRefreshed) {
            this._combatTrackerRefreshed = true;
            ui.combat.render(true);
        }
        if (this._playAnimation && this.sortedCombatants.length > 0) {
            this._playAnimation = false;
            const promises = this.portraits.map((p) => p.ready);
            this._promises = promises;
            Promise.all(promises).then(() => {
                this.playIntroAnimation();
            });
        }
    }

    reconcileCombatants(include = null) {
        if (!this.element) return;
        if (!this.portraits.length) return this.setupCombatants();
        const combatantsContainer = this.element.querySelector("#combatants");
        const combatants = this.sortedCombatants;
        if (include && !combatants.includes(include)) combatants.push(include);
        combatants.sort(this.combat._sortCombatants);
        const existing = new Map(this.portraits.map((p) => [p.combatant.id, p]));
        const portraits = combatants.map((c) => existing.get(c.id) ?? new CONFIG.combatTrackerDock.CombatantPortrait(c));
        const exiting = this.portraits.filter((p) => !portraits.includes(p));
        this.portraits = portraits;
        this.animateOrder(
            () => {
                exiting.forEach((p) => p.destroy());
                portraits.forEach((p) => p.element.isConnected || combatantsContainer.appendChild(p.element));
                this.element.classList.toggle("even", portraits.length % 2 === 0);
                this.autosize();
            },
            { exiting: exiting.map((p) => p.element) },
        );
    }

    animateOrder(mutate = () => {}, options = {}) {
        const combatantsContainer = this.element?.querySelector("#combatants");
        if (!combatantsContainer) return;
        return animateLayout(
            combatantsContainer,
            () => {
                mutate();
                this.updateActiveClasses();
                this.updateOrder();
            },
            { duration: CONFIG.combatTrackerDock.REORDER_ANIMATION_DURATION, vertical: this.isVertical, ...options },
        );
    }

    updateActiveClasses() {
        const current = this.combat.combatant;
        this.portraits.forEach((p) => p.element.classList.toggle("active", p.combatant === current));
    }

    setupSeparator(){
        const combatantsContainer = this.element.querySelector("#combatants");
        const turn = this.combat.turn + 1;
        const combatantsCount = this.sortedCombatants.length;
        const afterHalf = turn > Math.floor(combatantsCount / 2) || this.leftAligned ? 1 : 0;
        let separator = combatantsContainer.querySelector(":scope > .separator");
        if (!separator) {
            separator = document.createElement("div");
            separator.classList.add("separator");
            const line = document.createElement("div");
            line.classList.add("line");
            separator.appendChild(line);
            separator.appendChild(document.createElement("div"));
            combatantsContainer.appendChild(separator);
        }
        const round = separator.lastElementChild;
        round.className = `round ${this.isVertical ? "flexrow" : "flexcol"}`;
        round.innerHTML = this.isVertical ? `<i class="fal fa-angle-down"></i>${this.combat.round + afterHalf}` : `<i class="fal fa-angle-right"></i>${this.combat.round + afterHalf}`;
    }

    updateVisibility() {
        if (this._closed || !this.element || this._playAnimation) return;
        const visible = game.settings.get(MODULE_ID, "showCarousel");
        this.element.classList.toggle("hidden", !visible);
        document.body.classList.toggle("ctd-dock-visible", visible);
        document.body.classList.toggle("combat-dock-docked", visible && this.isDocked);
        if (visible) this.centerCurrentCombatant();
    }

    playIntroAnimation(easing = "cubic-bezier(0.22, 1, 0.36, 1)") {
        if (!game.settings.get(MODULE_ID, "showCarousel")) return this.updateVisibility();
        Hooks.callAll("combatDock:playIntroAnimation", this);

        const duration = CONFIG.combatTrackerDock.INTRO_ANIMATION_DURATION;
        const delayMultiplier = CONFIG.combatTrackerDock.INTRO_ANIMATION_DELAY;

        const isVertical = this.isVertical;
        const alignment = game.settings.get(MODULE_ID, "alignment");

        const transformAxis = isVertical ? "X" : "Y";
        const transformDirection = isVertical && alignment == "right" ? "" : "-";

        const playSlideInAnimation = (el, delay = 0) => {
            el.style.transform = `translate${transformAxis}(${transformDirection}150%)`;
            const anim = el.animate([{ transform: `translate${transformAxis}(${transformDirection}150%)` }, { transform: `translate${transformAxis}(0)` }], {
                duration: duration,
                easing: easing,
                //fill: "forwards",
                delay: delay,
            });

            anim.finished.then(() => {
                el.style.transform = "";
                Hooks.callAll("combatDock:playIntroAnimation:finished", this, el);
            });
        };
        let totalAnimationTime = 0;
        Array.from(this.element.querySelector("#combatants").children).forEach((el, index) => {
            const order = this.trueCarousel ? parseInt(el.style.order) / 100 : index;
            const delay = order * duration * delayMultiplier;
            totalAnimationTime = Math.max(totalAnimationTime, delay + duration);
            playSlideInAnimation(el, delay);
        });

        setTimeout(() => {
            if (isVertical) this.centerCurrentCombatant();
        }, totalAnimationTime + duration);

        setTimeout(() => this.updateVisibility(), 10);
    }

    autosize() {
        const max = parseInt(game.settings.get(MODULE_ID, "portraitSize"));
        const aspect = game.settings.get(MODULE_ID, "portraitAspect");
        this._currentPortraitSize = {
            max: max,
            aspect: aspect,
        };
        const verticalSize = max * aspect;
        if (!this.autoFit) return document.documentElement.style.setProperty("--combatant-portrait-size", max + "px");

        const sizeModifier = game.settings.get(MODULE_ID, "floatingSize");
        const combatantCount = this.portraits.length || this.sortedCombatants.length;
        let maxSpace, portraitSize;
        if (this.isVertical) {
            maxSpace = window.innerHeight * sizeModifier / 100;
        } else if (this.isDocked) {
            maxSpace = document.getElementById("ui-top").getBoundingClientRect().width * 0.9;
        } else {
            maxSpace = window.innerWidth * sizeModifier / 100;
        }
        portraitSize = this.isVertical ? Math.min(verticalSize, Math.floor(maxSpace / combatantCount)) / aspect : Math.min(max, Math.floor(maxSpace / combatantCount));

        document.documentElement.style.setProperty("--combatant-portrait-size", portraitSize / (this.isVertical ? 1 : 1.2) + "px");
    }

    updateCombatant(combatant, updates = {}) {
        if (combatant.combat !== this.combat) return;
        const portrait = this.portraits.find((p) => p.combatant === combatant);
        if (portrait) portrait.renderInner();
        if ("initiative" in updates || "defeated" in updates) this.reconcileCombatants(updates.defeated === false ? combatant : null);
    }

    updateCombatants() {
        this.portraits.forEach((p) => p.renderInner());
    }

    updateOrder() {
        this.setupSeparator();
        const separator = this.element.querySelector(".separator");
        const isTrueCarousel = this.trueCarousel;
        separator.style.display = isTrueCarousel ? "" : "none";
        if (this.sortedCombatants.filter((c) => c?.visible)?.length === 0) {
            separator.style.display = "none";
        }
        separator.classList.remove("vertical", "horizontal");
        separator.classList.add(this.isVertical ? "vertical" : "horizontal");

        const combatants = this.portraits.map((p) => p.combatant);

        if (!this.trueCarousel) return this.portraits.forEach((p) => p.element.style.setProperty("order", combatants.indexOf(p.combatant)));

        const isLeftAligned = this.leftAligned;

        //order combatants so that the current combatant is at the center
        const currentCombatant = this.combat.combatant;
        const currentCombatantIndex = combatants.findIndex((c) => c === currentCombatant) + combatants.length;
        const tempCombatantList = [...combatants, ...combatants, ...combatants];
        const halfLength = isLeftAligned ? combatants.length : Math.floor(combatants.length / 2);
        const orderedCombatants = tempCombatantList.slice(currentCombatantIndex - halfLength, currentCombatantIndex + halfLength + 1);

        const lastCombatant = combatants[combatants.length - 1];

        this.portraits.forEach((p) => {
            const combatant = orderedCombatants.find((c) => c === p.combatant);
            const index = orderedCombatants.findIndex((c) => c === combatant);
            p.element.style.setProperty("order", index * 100);
        });

        //get last combatant's order
        const lastCombatantOrder = this.portraits.find((p) => p.combatant === lastCombatant)?.element?.style?.order ?? 999999;
        //set separator's order to last combatant's order + 1

        separator.style.setProperty("order", parseInt(lastCombatantOrder) + 1);
    }

    updateStartEndButtons() {
        if(!this.element) return;
        const startButton = this.element.querySelector(`[data-action="start-combat"]`);
        const endButton = this.element.querySelector(`[data-action="end-combat"]`);
        startButton.style.display = this.combat.started ? "none" : "";
        endButton.style.display = this.combat.started ? "" : "none";
    }

    appendHtml(){
        if (this.isDocked) {
            return document.querySelector("#ui-top").prepend(this.element);
        }
    }

    _onRender(context, options) {
        if (this._closed) return this.close();
        super._onRender(context, options);
        this.setupCombatants();
        this.appendHtml();
        this.element.querySelectorAll(".buttons-container button").forEach((i) => {
            i.addEventListener("click", (e) => {
                const action = e.currentTarget.dataset.action;
                switch (action) {
                    case "previous-turn":
                        this.combat.previousTurn();
                        break;
                    case "next-turn":
                        this.combat.nextTurn();
                        break;
                    case "previous-round":
                        this.combat.previousRound();
                        break;
                    case "next-round":
                        this.combat.nextRound();
                        break;
                    case "end-combat":
                        this.combat.endCombat();
                        break;
                    case "roll-all":
                        this.combat.rollAll({ event: e });
                        break;
                    case "roll-npc":
                        this.combat.rollNPC({ event: e });
                        break;
                    case "reset":
                        this.combat.resetAll();
                        break;
                    case "configure":
                        new foundry.applications.apps.CombatTrackerConfig().render(true);
                        break;
                    case "start-combat":
                        this.combat.startCombat();
                        break;
                    case "add-event":
                        new AddEvent(this.combat).render(true);
                        break;
                }
            });
        });
        this.autosize();
        this.setControlsOrder();
        this.dragReorder?.destroy();
        if (game.user.isGM) this.dragReorder = new DockDragReorder(this);
        new foundry.applications.ux.ContextMenu(
            this.element.querySelector("#combatants"),
            ".combatant-portrait",
            [
                {
                    condition: game?.user?.isGM,
                    name: `${MODULE_ID}.contextMenu.setAsCurrent`,
                    icon: `<i class="fas fa-swords"></i>`,
                    callback: (el) => {
                        this.combat.update({ turn: this.sortedCombatants.indexOf(this.combat.combatants.get(el.dataset.combatantId)) });
                    },
                },
                ...game.combats.directory._getEntryContextOptions(),
            ],
            { jQuery: false, fixed: true }
        );
    }

    _onRenderCombatTracker() {
        this.portraits.forEach((p) => p.renderInner());
        this.updateStartEndButtons();
    }

    _onCombatTurn(combat, updates) {
        if (combat !== this.combat) return;
        const initiativeChanged = "combatants" in updates;
        if (!("turn" in updates) && !("round" in updates) && !initiativeChanged) return;
        if ("round" in updates) this._onRoundChange();
        if (initiativeChanged) this.portraits.sort((a, b) => this.combat.turns.indexOf(a.combatant) - this.combat.turns.indexOf(b.combatant));

        if (this._playAnimation && this.sortedCombatants.length > 0) {
            this._playAnimation = false;
            this.updateOrder();
            this.playIntroAnimation();
            return;
        }

        this.animateOrder();
        this.centerCurrentCombatant();
    }

    async _onRoundChange() {
        const toDelete = [];
        for (const combatant of this.combat.combatants) {
            const duration = combatant.getFlag(MODULE_ID, "duration");
            if (!duration) continue;
            const roundCreated = combatant.getFlag(MODULE_ID, "roundCreated");
            if (!roundCreated) continue;
            const currentRound = this.combat.round;
            const roundsElapsed = currentRound - roundCreated;
            if (roundsElapsed >= duration) {
                toDelete.push(combatant.id);
                ChatMessage.create({
                    speaker: { alias: "Combat Tracker Dock" },
                    content: game.i18n.localize("combat-tracker-dock.add-event.expired").replace("%n", `<strong>${combatant.name}</strong>`),
                    type: CONST.CHAT_MESSAGE_TYPES.OTHER,
                    whisper: [game.user.id],
                });
            }
        }
        if (toDelete.length > 0) {
            await this.combat.deleteEmbeddedDocuments("Combatant", toDelete);
        }
    }

    centerCurrentCombatant() {
        if(!this.element) return;
        const carouselStyle = game.settings.get(MODULE_ID, "carouselStyle");
        const combatantsEl = this.element.querySelector("#combatants");
        if (this.trueCarousel) {
            if (carouselStyle == 1) {
                return combatantsEl.scrollTo({
                    top: 0,
                    left: 0,
                    behavior: "smooth",
                });
            }

            combatantsEl.scrollTo({
                top: combatantsEl.scrollHeight / 2 - combatantsEl.offsetHeight / 2 + this._currentPortraitSize.max * this._currentPortraitSize.aspect,
                left: combatantsEl.scrollWidth / 2 - combatantsEl.offsetWidth / 2 + this._currentPortraitSize.max,
                behavior: "smooth",
            });
        } else {
            const current = this.portraits.find((p) => p.combatant === this.combat.combatants.get(this.combat?.current?.combatantId));
            if (!current) return;
            const el = current.element;
            el.scrollIntoView({
                behavior: "smooth",
                block: "center",
                inline: "center",
            });
        }
    }

    setControlsOrder() {
        const uiLeft = this.element.querySelector(".buttons-container.left");
        const uiRight = this.element.querySelector(".buttons-container.right");
        uiLeft.style.marginRight = "";
        uiRight.style.marginLeft = "";
        const combatants = this.element.querySelector("#combatants");
        const alignment = game.settings.get(MODULE_ID, "alignment");
        if (this.isVertical && alignment !== "center") {
            if (alignment == "right") {
                uiLeft.style.order = 0;
                uiLeft.style.marginRight = "1rem";
                uiRight.style.order = 1;
                combatants.style.order = 2;
            } else {
                uiLeft.style.order = 1;
                uiRight.style.order = 2;
                uiRight.style.marginLeft = "1rem";
                combatants.style.order = 0;
            }
        } else {
            uiLeft.style.order = "";
            uiRight.style.order = "";
            combatants.style.order = "";
        }
    }

    _onDeleteCombat(combat) {
        if (combat === this.combat) {
            this.close();
        }
    }

    _onCombatStart(combat) {
        if (combat === this.combat) this._playAnimation = true;
    }

    _onHoverToken(token, hover) {
        const portrait = this.portraits.find((p) => p.token === token);
        if (!portrait) return;
        portrait.element.classList.toggle("hovered", hover);
    }

    refresh() {
        if (this._closed) return;
        this.autosize();
        this.updateCombatants();
        this.appendHtml();
    }

    async restart() {
        await this.close();
        if (!game.combat) return;
        await new CombatDock().render({ force: true });
    }

    async close(...args) {
        this.removeHooks();
        this.dragReorder?.destroy();
        window.removeEventListener("resize", this._onResize);
        if (this.element) this.element.remove();
        document.body.classList.remove("combat-dock-docked", "ctd-dock-visible");
        this._closed = true;
        if (ui.combatDock === this) ui.combatDock = null;
        return super.close(...args);
    }
}
