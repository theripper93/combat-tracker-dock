import { MODULE_ID } from "../main.js";
import Sortable from "../sortable.js";
import { HandlebarsApplication, mergeClone } from "../lib/utils.js";
import { getResourceChoices } from "../lib/resources.js";

export class CustomResourcesConfig extends HandlebarsApplication {
    constructor () {
        super();
    }

    static get DEFAULT_OPTIONS() {
        return mergeClone(super.DEFAULT_OPTIONS, {
            tag: "form",
            id: "combat-dock-custom-resources-config",
            window: {
                title: `${MODULE_ID}.settings.customResourcesMenu.name`,
                contentClasses: ["standard-form"],
            },
            actions: {
                onAdd: this.onAdd,
                onReset: this.onReset,
            },
            form: {
                handler: this.#onSubmit,
                closeOnSubmit: true,
            },
        });
    }

    static get PARTS() {
        return {
            content: {
                template: `modules/combat-tracker-dock/templates/custom-resources-config.hbs`,
                classes: ["standard-form", "scrollable"],
            },
            footer: {
                template: "templates/generic/form-footer.hbs",
            },
        };
    }

    _prepareContext(options) {
        const attributeChoices = getResourceChoices({ includeActors: true, includeCustom: false });

        const saveButton = {
            type: "submit",
            action: "submit",
            icon: "fas fa-save",
            label: "combat-tracker-dock.settings.customResourcesMenu.form.save",
        };
        const resetButton = {
            type: "button",
            action: "onReset",
            icon: "fas fa-undo",
            label: "combat-tracker-dock.settings.customResourcesMenu.form.reset",
        };
        const addButton = {
            type: "button",
            action: "onAdd",
            icon: "fas fa-plus",
            label: "combat-tracker-dock.settings.customResourcesMenu.form.add",
        };

        return {resources: game.settings.get(MODULE_ID, "customResources"), attributeChoices, buttons: [saveButton, resetButton, addButton]};
    }

    _onRender(context, options) {
        super._onRender(context, options);
        const html = this.element;
        html.querySelectorAll(".attributePicker").forEach((picker) => {
            picker.addEventListener("change", (event) => {
                const value = event.target.value;
                const attributeInput = event.target.closest(".form-group").querySelector("input");
                attributeInput.value = value;
            });
        });
        Sortable.create(html.querySelector("ul"), {
            animation: 200,
            filter: "input",
            preventOnFilter: false,
        });
    }

    static async onAdd(event) {
        event.preventDefault();
        await this._saveData();
        const resources = game.settings.get(MODULE_ID, "customResources");
        resources.push({
            label: "",
            attr: "",
            max: "",
        });
        await game.settings.set(MODULE_ID, "customResources", resources);
        this.render({ force: true });
    }

    static async onReset(event) {
        event.preventDefault();
        const response = await foundry.applications.api.DialogV2.confirm({
            window: { title: `${MODULE_ID}.settings.customResourcesMenu.reset` },
            content: game.i18n.localize(`${MODULE_ID}.settings.customResourcesMenu.resetWarning`),
        });
        if(response) {
            const defaultSett = game.settings.settings.get("combat-tracker-dock.customResources").default;
            await game.settings.set(MODULE_ID, "customResources", defaultSett);
            this.render({ force: true });
        }
    }

    async _saveData() {
        let resources = this._getSubmitData();
        resources = resources.filter((resource) => resource.attr !== "");
        await game.settings.set(MODULE_ID, "customResources", resources);
    }

    static async #onSubmit(event) {
        event.preventDefault();
        await this._saveData();
        this.close();
    }

    _getSubmitData() {
        let data = [];
        const li = this.element.querySelectorAll("li");
        for (let i = 0; i < li.length; i++) {
            const label = li[i].querySelector(".label").value.trim();
            const attr = li[i].querySelector(".attr").value.trim();
            const max = li[i].querySelector(".max").value.trim();
            data.push({label, attr, max});
        }
        return data;
    }
}
