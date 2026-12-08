/**
 * PF1 PG ocultos (Health Estimate).
 *
 * For non-GM users, hides the current hit points of player characters and shows the
 * Health Estimate description instead. Maximum HP stays visible.
 *
 * Where the current HP is hidden:
 *  - pf1 actor sheet header (hp / vigor / wounds current, optionally temp and nonlethal),
 *    including the extended tooltip that lists @attributes.hp.value, offset, etc.
 *  - token resource bars tied to hp / vigor / wounds
 *  - token HUD bar inputs (removed)
 *  - combat tracker resource column
 *
 * By default players cannot change their current HP either: the sheet and HUD offer no
 * field, and any update from a player's client that touches current HP, temp HP,
 * nonlethal, vigor or wounds has those keys stripped (chat damage buttons, macros…).
 * pf1's rest is let through by default ("restHeals"), so resting still heals.
 * The "playerEdit" setting brings back a blind field ("-5", "+3", "=10") instead.
 *
 * Built against Foundry v13 (351), pf1 11.11 and Health Estimate 34.3.9.
 *
 * Note: this is a presentation layer. The data is still sent to every client that can
 * see the actor, so a player who opens the browser console can read it.
 */

const MODULE_ID = "pf1-hide-player-hp";

/** Token bar / combat resource attributes that count as health. */
const HEALTH_ATTR_RE = /^attributes\.(hp|vigor|wounds)(\.|$)/;

/**
 * Sheet fields to mask. `kind` decides what replaces the value:
 *  - main: the Health Estimate description
 *  - other: a "?"
 * `setting` names the module setting that turns the field on (absent = always hidden).
 */
const SHEET_FIELDS = [
  { name: "system.attributes.hp.value", kind: "main" },
  { name: "system.attributes.vigor.value", kind: "main" },
  { name: "system.attributes.wounds.value", kind: "other" },
  { name: "system.attributes.hp.temp", kind: "other", setting: "hideTemp" },
  { name: "system.attributes.vigor.temp", kind: "other", setting: "hideTemp" },
  { name: "system.attributes.hp.nonlethal", kind: "other", setting: "hideNonlethal" },
];

/** pf1 classes that give a span its edit behaviour; dropped from the masked copy. */
const BEHAVIOUR_CLASSES = ["direct", "wheel-change", "allow-relative", "placeholder"];

const t = (key) => game.i18n.localize(`PHH.${key}`);
const setting = (key) => game.settings.get(MODULE_ID, key);

/** Render hooks pass jQuery (AppV1) or an HTMLElement (AppV2); return the element. */
function toElement(html) {
  if (!html) return null;
  if (html.nodeType === 1) return html;
  return html[0]?.nodeType === 1 ? html[0] : null;
}

/* -------------------------------------------- */
/*  Who and what is hidden                      */
/* -------------------------------------------- */

function isProtectedActor(actor) {
  if (!actor) return false;
  if (setting("scope") === "owned") return actor.hasPlayerOwner;
  return actor.type === "character" && actor.hasPlayerOwner;
}

/** True when the current user must not see this actor's current HP. */
function shouldHide(actor) {
  if (game.user.isGM) return false;
  if (!setting("enabled")) return false;
  return isProtectedActor(actor);
}

/** Tooltip paths (as pf1 writes them, e.g. "@attributes.hp.value") to remove. */
function isHiddenTooltipPath(path) {
  const m = /^@attributes\.(hp|vigor|wounds)\.(\w+)$/.exec(path ?? "");
  if (!m) return false;
  const [, , key] = m;
  if (key === "value" || key === "offset") return true;
  if (key === "temp") return setting("hideTemp");
  if (key === "nonlethal") return setting("hideNonlethal");
  return false;
}

/** Current-state keys a player may not change while "playerEdit" is off. */
const LOCKED_KEYS = {
  hp: ["value", "offset", "temp", "nonlethal"],
  vigor: ["value", "offset", "temp"],
  wounds: ["value", "offset"],
};
const LOCKED_FLAT_RE = /^system\.attributes\.(hp|vigor|wounds)\.(value|offset|temp|nonlethal)$/;

function isHealthAttribute(attribute) {
  return typeof attribute === "string" && HEALTH_ATTR_RE.test(attribute);
}

/* -------------------------------------------- */
/*  Health Estimate                             */
/* -------------------------------------------- */

/**
 * Health Estimate's API wants a canvas Token. When the actor has no token on the
 * current scene (sheet opened from the sidebar) we pass a stand-in built from the
 * prototype token: the PF1 provider only reads token.actor, plus flags and disposition.
 */
function makeStandInToken(actor) {
  const proto = actor.prototypeToken;
  const flags = proto?.flags ?? {};
  const document = {
    actor,
    name: proto?.name ?? actor.name,
    disposition: proto?.disposition ?? CONST.TOKEN_DISPOSITIONS.FRIENDLY,
    flags,
    getFlag: (scope, key) => foundry.utils.getProperty(flags, `${scope}.${key}`),
  };
  return { actor, document, name: document.name, id: null, combatant: null };
}

/** @returns {{desc: string, color: string}|null} */
function getEstimate(actor) {
  const he = game.healthEstimate;
  if (!he) return null;
  const token = actor.getActiveTokens(true)[0] ?? makeStandInToken(actor);
  try {
    // Health Estimate itself hides the estimate from players when this flag is set.
    if (he.hideEstimate?.(token)) return null;
    const { desc, color } = he.getEstimation(token);
    if (!desc) return null;
    return { desc, color };
  } catch (err) {
    console.warn(`${MODULE_ID} | Health Estimate no pudo calcular la estimación de ${actor.name}`, err);
    return null;
  }
}

/* -------------------------------------------- */
/*  Blind adjustment                            */
/* -------------------------------------------- */

/** Same grammar as pf1's sheet fields: "-5" / "+5" relative, "5" or "=5" absolute. */
function fallbackAdjust(initial, command, max) {
  const m = command.match(/(?<abs>=)?(?<op>[+-]+)?(?<value>\d+)/);
  if (!m) return initial;
  const { abs, op, value } = m.groups;
  let n = parseInt(value);
  if (op === "-" || op === "--") n = -n;
  const absolute = abs === "=" || op === "--" || op === "++" || (!abs && !op);
  let result = absolute ? n : initial + n;
  if (Number.isFinite(max)) result = Math.min(result, max);
  return result;
}

async function applyCommand(actor, path, command) {
  const current = Number(foundry.utils.getProperty(actor, path)) || 0;
  let max = null;
  if (path.endsWith(".value")) {
    max = Number(foundry.utils.getProperty(actor, path.replace(/\.value$/, ".max")));
    if (!Number.isFinite(max)) max = null;
  }
  const adjust = globalThis.pf1?.utils?.internal?.adjustNumberByStringCommand ?? fallbackAdjust;
  const next = adjust(current, command, max, current);
  if (!Number.isFinite(next) || next === current) return;
  await actor.update({ [path]: next });
  ui.notifications.info(t("Applied"));
}

/**
 * Swap the masked element for an empty text field. Nothing typed is ever pre-filled, so
 * the current value is never shown. Enter or leaving the field applies, Escape cancels.
 */
function openBlindInput(event, masked, actor, path) {
  event.preventDefault();
  event.stopPropagation();

  const input = document.createElement("input");
  input.type = "text";
  input.className = "phh-adjust";
  input.placeholder = "±";
  input.autocomplete = "off";
  input.dataset.tooltip = t("AdjustHint");
  masked.replaceWith(input);
  input.focus();

  let done = false;
  const finish = (apply) => {
    if (done) return;
    done = true;
    const command = input.value.trim();
    input.replaceWith(masked);
    if (apply && command) applyCommand(actor, path, command);
  };

  // Keep these events away from the sheet form so it doesn't submit on its own.
  for (const type of ["change", "input", "focusout", "keyup", "keypress"]) {
    input.addEventListener(type, (ev) => ev.stopPropagation());
  }
  input.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "Enter") {
      ev.preventDefault();
      finish(true);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
}

/* -------------------------------------------- */
/*  Actor sheet                                 */
/* -------------------------------------------- */

function buildMasked(original, text, { color, editable, onEdit }) {
  const masked = document.createElement("span");
  for (const cls of original.classList) {
    if (!BEHAVIOUR_CLASSES.includes(cls) && !cls.endsWith("-input")) masked.classList.add(cls);
  }
  masked.classList.add("phh-masked");
  masked.textContent = text;
  if (color) masked.style.color = color;
  if (editable) {
    masked.classList.add("phh-editable");
    masked.dataset.tooltip = t("ClickToAdjust");
    masked.addEventListener("click", onEdit);
  } else {
    masked.classList.add("readonly");
    masked.dataset.tooltip = t("Hidden");
  }
  return masked;
}

function maskSheet(app, html) {
  const actor = app.actor;
  if (!shouldHide(actor)) return;
  const root = toElement(html);
  if (!root) return;

  patchTooltip(app);

  const estimate = getEstimate(actor);
  const editable = app.isEditable && setting("playerEdit");

  for (const field of SHEET_FIELDS) {
    if (field.setting && !setting(field.setting)) continue;
    for (const el of root.querySelectorAll(`[name="${field.name}"]`)) {
      const isMain = field.kind === "main";
      const text = isMain ? (estimate?.desc ?? "?") : "?";
      const masked = buildMasked(el, text, {
        color: isMain ? estimate?.color : null,
        editable,
        onEdit: (ev) => openBlindInput(ev, masked, actor, field.name),
      });
      if (isMain) masked.classList.add("phh-estimate");
      el.replaceWith(masked);
    }
  }
}

/**
 * pf1's extended tooltip on the HP box lists value, offset (value - max), temp and
 * nonlethal. Wrap this sheet's _getTooltipContext so those rows are dropped.
 */
function patchTooltip(app) {
  if (app._phhTooltipPatched || typeof app._getTooltipContext !== "function") return;
  const original = app._getTooltipContext;
  app._getTooltipContext = async function (key, context) {
    const result = await original.call(this, key, context);
    if (shouldHide(this.actor) && Array.isArray(context?.paths)) {
      context.paths = context.paths.filter((p) => !isHiddenTooltipPath(p?.path));
    }
    return result;
  };
  app._phhTooltipPatched = true;
}

/* -------------------------------------------- */
/*  Tokens: bars and HUD                        */
/* -------------------------------------------- */

function hideTokenBars(token) {
  if (!setting("hideBars") || !shouldHide(token.actor) || !token.bars) return;
  for (const bar of ["bar1", "bar2"]) {
    const attr = token.document.getBarAttribute?.(bar);
    if (attr && isHealthAttribute(attr.attribute) && token.bars[bar]) token.bars[bar].visible = false;
  }
}

function maskTokenHUD(app, html) {
  const token = app.object ?? app.token;
  const actor = token?.actor ?? app.document?.actor;
  if (!token || !shouldHide(actor)) return;
  const root = toElement(html);
  if (!root) return;

  for (const bar of ["bar1", "bar2"]) {
    const attr = token.document.getBarAttribute?.(bar);
    if (!attr || !isHealthAttribute(attr.attribute)) continue;
    const original = root.querySelector(`input[name="${bar}"]`);
    if (!original) continue;

    if (!setting("playerEdit") || !actor.isOwner) {
      original.remove();
      continue;
    }

    // Replace the core input rather than blanking it: core may treat an empty value
    // as 0 when the field loses focus. Ours has no name, so the HUD ignores it.
    const input = document.createElement("input");
    input.type = "text";
    input.className = original.className;
    input.classList.add("phh-hud");
    input.placeholder = "±";
    input.autocomplete = "off";
    input.dataset.tooltip = t("AdjustHint");

    const path = attr.type === "bar" ? `system.${attr.attribute}.value` : `system.${attr.attribute}`;
    let busy = false;
    const apply = () => {
      const command = input.value.trim();
      input.value = "";
      if (command && !busy) {
        busy = true;
        applyCommand(actor, path, command).finally(() => (busy = false));
      }
    };
    for (const type of ["change", "input", "focusout", "keyup", "keypress", "click", "pointerdown"]) {
      input.addEventListener(type, (ev) => ev.stopPropagation());
    }
    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") {
        ev.preventDefault();
        apply();
        input.blur();
      }
    });
    input.addEventListener("blur", apply);
    original.replaceWith(input);
  }
}

/* -------------------------------------------- */
/*  Block player-side HP changes                */
/* -------------------------------------------- */

/**
 * pf1 11 converts hp/vigor/wounds "value" into "offset" (value - max) in Actor#_preUpdate,
 * so max changes (level up) never touch these keys. Strip both spellings, in nested and
 * flattened form, and let the rest of the update go through.
 * pf1's Actor#performRest tags its update with options.pf1.action === "rest".
 */
function stripPlayerHealthChanges(actor, changes, options, userId) {
  if (userId !== game.user.id || !shouldHide(actor) || setting("playerEdit")) return;
  if (options?.pf1?.action === "rest" && setting("restHeals")) return;
  let stripped = false;

  const attrs = changes?.system?.attributes;
  if (attrs && typeof attrs === "object") {
    for (const [res, keys] of Object.entries(LOCKED_KEYS)) {
      const data = attrs[res];
      if (!data || typeof data !== "object") continue;
      for (const key of keys) {
        if (key in data) {
          delete data[key];
          stripped = true;
        }
      }
    }
  }
  for (const key of Object.keys(changes ?? {})) {
    if (LOCKED_FLAT_RE.test(key)) {
      delete changes[key];
      stripped = true;
    }
  }

  if (stripped) ui.notifications.warn(t("GMOnly"));
}

/* -------------------------------------------- */
/*  Combat tracker                              */
/* -------------------------------------------- */

function trackedResource() {
  try {
    const key = globalThis.Combat?.CONFIG_SETTING ?? "combatTrackerConfig";
    return game.settings.get("core", key)?.resource ?? null;
  } catch {
    return null;
  }
}

function maskCombatTracker(app, html) {
  if (game.user.isGM || !setting("enabled") || !setting("hideCombatResource")) return;
  if (!isHealthAttribute(trackedResource())) return;
  const root = toElement(html);
  if (!root) return;

  for (const li of root.querySelectorAll("[data-combatant-id]")) {
    const combat = app.viewed ?? game.combat;
    const combatant = combat?.combatants.get(li.dataset.combatantId);
    if (!combatant || !shouldHide(combatant.actor)) continue;
    for (const res of li.querySelectorAll(".token-resource")) res.remove();
  }
}

/* -------------------------------------------- */
/*  Settings                                    */
/* -------------------------------------------- */

function refreshEverything() {
  const ActorSheetV1 = foundry.appv1?.sheets?.ActorSheet ?? globalThis.ActorSheet;
  for (const app of Object.values(ui.windows)) {
    if (ActorSheetV1 && app instanceof ActorSheetV1) app.render();
  }
  for (const token of canvas?.tokens?.placeables ?? []) token.renderFlags.set({ refreshBars: true });
  canvas?.hud?.token?.close?.();
  ui.combat?.render();
}

function registerSettings() {
  const common = { scope: "world", config: true, onChange: refreshEverything };

  game.settings.register(MODULE_ID, "enabled", {
    ...common,
    name: "PHH.Settings.Enabled.Name",
    hint: "PHH.Settings.Enabled.Hint",
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "scope", {
    ...common,
    name: "PHH.Settings.Scope.Name",
    hint: "PHH.Settings.Scope.Hint",
    type: String,
    choices: {
      character: "PHH.Settings.Scope.Character",
      owned: "PHH.Settings.Scope.Owned",
    },
    default: "character",
  });

  game.settings.register(MODULE_ID, "hideTemp", {
    ...common,
    name: "PHH.Settings.HideTemp.Name",
    hint: "PHH.Settings.HideTemp.Hint",
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "hideNonlethal", {
    ...common,
    name: "PHH.Settings.HideNonlethal.Name",
    hint: "PHH.Settings.HideNonlethal.Hint",
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "playerEdit", {
    ...common,
    name: "PHH.Settings.PlayerEdit.Name",
    hint: "PHH.Settings.PlayerEdit.Hint",
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "restHeals", {
    ...common,
    name: "PHH.Settings.RestHeals.Name",
    hint: "PHH.Settings.RestHeals.Hint",
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "hideBars", {
    ...common,
    name: "PHH.Settings.HideBars.Name",
    hint: "PHH.Settings.HideBars.Hint",
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "hideCombatResource", {
    ...common,
    name: "PHH.Settings.HideCombatResource.Name",
    hint: "PHH.Settings.HideCombatResource.Hint",
    type: Boolean,
    default: true,
  });
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

Hooks.once("init", registerSettings);

Hooks.once("ready", () => {
  if (game.user.isGM && !game.modules.get("healthEstimate")?.active) {
    ui.notifications.warn(t("MissingHealthEstimate"), { permanent: true });
  }
});

Hooks.on("renderActorSheetPF", maskSheet);
Hooks.on("refreshToken", hideTokenBars);
Hooks.on("renderTokenHUD", maskTokenHUD);
Hooks.on("renderCombatTracker", maskCombatTracker);
Hooks.on("preUpdateActor", stripPlayerHealthChanges);
