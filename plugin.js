/**
 * Hush — Hermes desktop plugin.
 *
 * Boosts (or lowers) only Hermes's own synthesized UI cues: turn-completion
 * sound, wake chime, thinking blips. Radio, TTS voice, microphone paths and the
 * OS notification-banner sound are left untouched.
 *
 * Audio: AudioNode.prototype.connect/disconnect are wrapped. A GainNode
 * connecting to an AudioDestinationNode of a "cue" context is re-routed through
 *   boost GainNode -> soft-clip WaveShaper -> real destination.
 * A context is a cue context only once it has connected an OscillatorNode or a
 * ConvolverNode (the cues are synthesised; spoken replies are decoded buffers
 * played in contexts of their own and never use either). It is never one if it
 * is an OfflineAudioContext or has created a media source/destination or a
 * ScriptProcessor (radio, mic). A gain connected to the destination before its
 * context is known is re-routed when the first oscillator arrives. Sounds
 * played before the plugin loads are not boosted.
 *
 * Features: volume 25–800 %, mute, quiet hours, lower/silence while a Hermes
 * window has focus, status-bar chip, live sync across windows (localStorage).
 *
 * Plain ESM, loaded uncompiled. Imports: @hermes/plugin-sdk, react, jsx-runtime.
 */

import {
	atom,
	Button,
	host,
	icons,
	Input,
	ListRow,
	pluginSettingsHref,
	SegmentedControl,
	STATUSBAR_AREAS,
	Switch,
	ToggleRow,
	usePluginI18n,
	usePortalShell,
	useValue,
} from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const ID = "hush";
const VERSION = "1.0.0";
const KEY = Symbol.for("hermes.plugin.hush");
const LEGACY_PREFIX = "hermes.plugin.sound-volume."; // settings saved by the pre-release name
const WRAP_VER = 3; // bump when the connect wrapper changes (hot reload over an older one)
const STORAGE_PREFIX = `hermes.plugin.${ID}.`;
const MIN = 25;
const MAX = 800;
const STEP = 25;
const DEFAULT = 300;
const LOWER_FACTOR = 0.3;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EXCLUDING_FACTORIES = [
	"createMediaElementSource",
	"createMediaStreamSource",
	"createMediaStreamDestination",
	"createScriptProcessor",
	"createMediaStreamTrackSource",
];
// Node classes whose presence marks a context as non-cue (backstop for
// constructor-built nodes and contexts that predate the plugin).
const EXCLUDING_NODES = [
	"MediaElementAudioSourceNode",
	"MediaStreamAudioSourceNode",
	"MediaStreamAudioDestinationNode",
	"MediaStreamTrackAudioSourceNode",
	"ScriptProcessorNode",
];
// Node classes that only Hermes's synthesised cues use: their presence marks a
// context as a cue context. Speech (TTS) plays decoded buffers through a gain
// and never connects either of these.
const CUE_NODES = ["OscillatorNode", "ConvolverNode"];

// Nous Girl with headphones, 256 px WebP.
const ART = "data:image/webp;base64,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";

// ---- settings model ---------------------------------------------------------

export const DEFAULTS = Object.freeze({
	gain: DEFAULT,
	muted: false,
	quietEnabled: false,
	quietStart: "22:00",
	quietEnd: "08:00",
	quietLevel: 25,
	focusMode: "always",
});
const FOCUS_MODES = ["always", "lower", "background"];

const stepClamp = (v, lo, hi, step, fallback) => {
	const n = Number(v);
	if (v === null || v === "" || typeof v === "boolean" || !Number.isFinite(n)) return fallback;
	return Math.min(hi, Math.max(lo, Math.round(n / step) * step));
};
export const clampPercent = (v) => stepClamp(v, MIN, MAX, STEP, DEFAULT);

const VALIDATORS = {
	gain: (v) => clampPercent(v),
	muted: (v) => v === true,
	quietEnabled: (v) => v === true,
	quietStart: (v) => (typeof v === "string" && TIME_RE.test(v) ? v : DEFAULTS.quietStart),
	quietEnd: (v) => (typeof v === "string" && TIME_RE.test(v) ? v : DEFAULTS.quietEnd),
	quietLevel: (v) => stepClamp(v, 0, 100, 5, DEFAULTS.quietLevel),
	focusMode: (v) => (FOCUS_MODES.includes(v) ? v : DEFAULTS.focusMode),
};

export function validate(key, value) {
	return VALIDATORS[key] ? VALIDATORS[key](value) : undefined;
}

export function readSettings(storage) {
	const out = {};
	for (const key of Object.keys(DEFAULTS)) out[key] = validate(key, storage.get(key, DEFAULTS[key]));
	return out;
}

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Is `now` (local wall clock) inside the quiet window? End is exclusive; start == end is off. */
export function inQuietHours(st, now) {
	if (!st.quietEnabled) return false;
	const s = minutes(st.quietStart);
	const e = minutes(st.quietEnd);
	if (s === e) return false;
	const m = now.getHours() * 60 + now.getMinutes();
	return s < e ? s <= m && m < e : m >= s || m < e;
}

export function focusFactor(st, focused) {
	if (!focused || st.focusMode === "always") return 1;
	return st.focusMode === "lower" ? LOWER_FACTOR : 0;
}

/** Live multiplier for the boost chain (1 = the app's own level). */
export function effectiveGain(st, now, focused) {
	if (st.muted) return 0;
	const quiet = inQuietHours(st, now) ? st.quietLevel / 100 : 1;
	return (st.gain / 100) * quiet * focusFactor(st, focused);
}

// ---- audio routing ----------------------------------------------------------


// Soft clip: linear up to 0.8, then a tanh knee (ceiling ≈ 0.95 at full scale).
export function softClipCurve(size = 2049) {
	const curve = new Float32Array(size);
	const knee = 0.8;
	for (let i = 0; i < size; i++) {
		const x = (i / (size - 1)) * 2 - 1;
		const a = Math.abs(x);
		const y = a <= knee ? a : knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee));
		curve[i] = Math.sign(x) * y;
	}
	return curve;
}

/**
 * Shared state lives on globalThis so a hot reload (new module instance) sees
 * the true originals and the existing chains instead of wrapping a wrapper.
 */
function shared(win) {
	if (!win[KEY]) {
		win[KEY] = {
			active: false,
			gain: DEFAULT / 100,
			gainNow: null, // () => effective gain at this instant (set by register)
			originals: null,
			wrappers: null,
			chains: new WeakMap(), // context -> { boost, shaper }
			chainList: new Set(), // for live gain updates (contexts live for the window)
			routed: new WeakMap(), // source node -> chain input
			excluded: new WeakSet(), // contexts
			cue: new WeakSet(), // contexts known to play synthesised cues
			pending: new WeakMap(), // context -> Set of gains on the destination, not yet routed
			own: new WeakSet(), // our chain nodes
			testCtx: null,
		};
	}
	return win[KEY];
}

function isOffline(win, ac) {
	const Off = win.OfflineAudioContext || win.webkitOfflineAudioContext;
	return !!Off && ac instanceof Off;
}

function chainFor(win, s, ac) {
	let chain = s.chains.get(ac);
	if (chain) return chain;
	const boost = s.originals.createGain.call(ac);
	boost.gain.value = s.gain;
	const shaper = ac.createWaveShaper();
	shaper.curve = softClipCurve();
	shaper.oversample = "2x";
	s.own.add(boost);
	s.own.add(shaper);
	s.originals.connect.call(boost, shaper);
	s.originals.connect.call(shaper, ac.destination);
	chain = { boost, shaper, ac };
	s.chains.set(ac, chain);
	s.chainList.add(chain);
	return chain;
}

function isExcludingNode(win, node) {
	return EXCLUDING_NODES.some((n) => typeof win[n] === "function" && node instanceof win[n]);
}

function isCueNode(win, node) {
	return CUE_NODES.some((n) => typeof win[n] === "function" && node instanceof win[n]);
}

// A gain on its way to the speakers of a context that is not excluded.
function isCandidate(win, s, node, target) {
	if (!s.active) return false;
	if (!(node instanceof win.GainNode)) return false;
	if (!(target instanceof win.AudioDestinationNode)) return false;
	if (s.own.has(node)) return false;
	const ac = node.context;
	if (!ac || s.excluded.has(ac) || isOffline(win, ac)) return false;
	return true;
}

function routeInto(win, s, node, rest) {
	const chain = chainFor(win, s, node.context);
	applyNow(s);
	s.originals.connect.call(node, chain.boost, ...rest);
	s.routed.set(node, chain.boost);
}

// The context has just shown it plays cues: move the gains that reached its
// destination before that through the boost chain.
function markCue(win, s, ac) {
	if (s.cue.has(ac)) return;
	s.cue.add(ac);
	const waiting = s.pending.get(ac);
	if (!waiting) return;
	s.pending.delete(ac);
	if (s.excluded.has(ac) || isOffline(win, ac)) return;
	for (const node of waiting) {
		try {
			s.originals.disconnect.call(node, ac.destination);
			routeInto(win, s, node, []);
		} catch {
			try {
				s.originals.connect.call(node, ac.destination); // keep it audible
			} catch {
				/* ignore */
			}
		}
	}
}

// Each cue picks the gain valid when it starts (quiet hours, focus).
function applyNow(s) {
	if (!s.gainNow) return;
	try {
		const g = s.gainNow();
		if (g === s.gain) return;
		s.gain = g;
		for (const c of s.chainList) {
			c.boost.gain.cancelScheduledValues(c.ac.currentTime);
			c.boost.gain.value = g;
		}
	} catch {
		/* keep the previous gain */
	}
}

/** Set the live multiplier (1 = unity) on every chain, smoothly. */
export function setGain(win, gain) {
	const s = shared(win);
	const g = Number.isFinite(gain) ? Math.max(0, Math.min(MAX / 100, gain)) : DEFAULT / 100;
	if (g === s.gain) return;
	s.gain = g;
	for (const { boost, ac } of s.chainList) {
		try {
			boost.gain.cancelScheduledValues(ac.currentTime);
			boost.gain.setTargetAtTime(s.gain, ac.currentTime, 0.02);
			if (ac.state !== "running") boost.gain.value = s.gain;
		} catch {
			/* never let a volume change break audio */
		}
	}
}

/** Install the interception. Returns an idempotent disposer. */
export function install(win, gain = DEFAULT / 100) {
	const s = shared(win);
	const NodeProto = win.AudioNode?.prototype;
	const CtxProto = (win.BaseAudioContext || win.AudioContext)?.prototype;
	if (!NodeProto || !CtxProto) return () => {};

	if (!s.originals) {
		s.originals = {
			connect: NodeProto.connect,
			disconnect: NodeProto.disconnect,
			createGain: CtxProto.createGain,
			// Media factories live on AudioContext.prototype in Chromium, not on
			// BaseAudioContext.prototype: record the prototype that owns each.
			factories: Object.fromEntries(
				EXCLUDING_FACTORIES.map((name) => {
					const owner = [win.AudioContext?.prototype, win.webkitAudioContext?.prototype, CtxProto].find(
						(proto) => proto && Object.prototype.hasOwnProperty.call(proto, name) && typeof proto[name] === "function",
					);
					return owner ? [name, { owner, fn: owner[name] }] : null;
				}).filter(Boolean),
			),
		};
	}
	const o = s.originals;
	if (s.wrappers && s.ver !== WRAP_VER) {
		if (NodeProto.connect === s.wrappers.connect) NodeProto.connect = o.connect;
		for (const [name, fn] of Object.entries(s.wrappers.factories || {})) {
			const f = o.factories[name];
			if (f && f.owner[name] === fn) f.owner[name] = f.fn;
		}
		s.wrappers = null;
	}
	if (s.ver !== WRAP_VER) {
		// Older versions boosted every context, speech included: make chains in
		// contexts not known to play cues transparent, and stop updating them.
		s.cue ??= new WeakSet();
		s.pending ??= new WeakMap();
		for (const chain of [...s.chainList]) {
			if (s.cue.has(chain.ac)) continue;
			try {
				chain.boost.gain.cancelScheduledValues(chain.ac.currentTime);
				chain.boost.gain.value = 1;
				chain.shaper.curve = null;
				chain.shaper.oversample = "none";
			} catch {
				/* ignore */
			}
			s.chainList.delete(chain);
			s.chains.delete(chain.ac);
		}
	}
	s.ver = WRAP_VER;

	if (!s.wrappers) {
		const connect = function (target, ...rest) {
			try {
				if (s.active && this.context && !s.own.has(this)) {
					if (isExcludingNode(win, this)) s.excluded.add(this.context);
					else if (isCueNode(win, this)) markCue(win, s, this.context);
				}
			} catch {
				/* ignore */
			}
			if (isCandidate(win, s, this, target)) {
				if (s.cue.has(this.context)) {
					try {
						routeInto(win, s, this, rest);
						return target;
					} catch {
						/* fall through to the untouched path */
					}
				} else if (rest.length === 0) {
					// Unknown context: play untouched for now, route if it turns out to be a cue.
					let waiting = s.pending.get(this.context);
					if (!waiting) s.pending.set(this.context, (waiting = new Set()));
					waiting.add(this);
				}
			}
			return o.connect.call(this, target, ...rest);
		};
		const disconnect = function (target, ...rest) {
			if (this.context && (target === undefined || target instanceof win.AudioDestinationNode)) {
				s.pending?.get(this.context)?.delete(this);
			}
			if (target instanceof win.AudioDestinationNode) {
				const input = s.routed.get(this);
				if (input && input.context === target.context) {
					s.routed.delete(this);
					return o.disconnect.call(this, input, ...rest);
				}
			}
			return o.disconnect.apply(this, arguments);
		};
		const factories = Object.fromEntries(
			Object.entries(o.factories).map(([name, { fn }]) => [
				name,
				function (...args) {
					s.excluded.add(this);
					return fn.apply(this, args);
				},
			]),
		);
		s.wrappers = { connect, disconnect, factories };
	}
	const w = s.wrappers;

	NodeProto.connect = w.connect;
	NodeProto.disconnect = w.disconnect;
	for (const [name, fn] of Object.entries(w.factories)) o.factories[name].owner[name] = fn;
	s.active = true;
	s.gain = -1;
	setGain(win, gain);

	let disposed = false;
	return () => {
		if (disposed) return;
		disposed = true;
		s.active = false;
		s.gainNow = null;
		// Restore only what is still ours, never another patcher's method.
		if (NodeProto.connect === w.connect) NodeProto.connect = o.connect;
		// The disconnect wrapper stays: already routed nodes need it to map
		// disconnect(destination) to their chain (the original would throw).
		// For every unrouted node it is a pure pass-through.
		for (const [name, fn] of Object.entries(w.factories)) {
			const { owner, fn: original } = o.factories[name];
			if (owner[name] === fn) owner[name] = original;
		}
		if (s.testCtx) {
			void s.testCtx.close?.().catch(() => undefined);
			s.testCtx = null;
		}
		// Already routed nodes stay routed, at unity gain.
		for (const { boost } of s.chainList) {
			try {
				boost.gain.value = 1;
			} catch {
				/* ignore */
			}
		}
	};
}

// ---- test cue ---------------------------------------------------------------

function playTest(win) {
	const s0 = shared(win);
	s0.testing = true; // cleared by the runtime after the cue (see test())
	try {
		playTestNotes(win);
	} catch {
		s0.testing = false;
	}
}

function playTestNotes(win) {
	const Ctor = win.AudioContext || win.webkitAudioContext;
	if (!Ctor) return;
	const s = shared(win);
	s.testCtx ??= new Ctor();
	const ac = s.testCtx;
	if (ac.state === "suspended") void ac.resume().catch(() => undefined);
	// Shaped like the completion cue: two soft sine notes at the app's level.
	const t0 = ac.currentTime + 0.02;
	const master = ac.createGain();
	master.gain.value = 0.48 * 0.88;
	master.connect(ac.destination); // routed through the boost chain
	for (const [freq, start, peak] of [
		[329.63, 0, 0.05],
		[261.63, 0.08, 0.07],
	]) {
		const osc = ac.createOscillator();
		const env = ac.createGain();
		osc.type = "sine";
		osc.frequency.value = freq;
		env.gain.setValueAtTime(0.0001, t0 + start);
		env.gain.exponentialRampToValueAtTime(peak, t0 + start + 0.04);
		env.gain.exponentialRampToValueAtTime(0.0001, t0 + start + 0.5);
		osc.connect(env);
		env.connect(master);
		osc.start(t0 + start);
		osc.stop(t0 + start + 0.55);
	}
}


// ---- runtime (one per register) --------------------------------------------

function createRuntime(ctx, win) {
	const s = shared(win);
	const doc = win.document;
	const $settings = atom(readSettings(ctx.storage));
	const isFocused = () => !!doc && doc.visibilityState === "visible" && doc.hasFocus();
	const $live = atom({ focused: isFocused(), now: Date.now() });

	const gainNow = () => effectiveGain($settings.get(), new Date(), s.testing ? false : isFocused());
	s.gainNow = gainNow;

	const refresh = () => {
		$live.set({ focused: isFocused(), now: Date.now() });
		setGain(win, gainNow());
	};

	const update = (key, value) => {
		const v = validate(key, value);
		if (v === undefined) return;
		const cur = $settings.get();
		if (cur[key] === v) return;
		ctx.storage.set(key, v); // other windows get a `storage` event
		$settings.set({ ...cur, [key]: v });
		refresh();
	};

	// Another window changed our keys: reload (validated), never write back.
	const onStorage = (e) => {
		if (e.key !== null && !String(e.key).startsWith(STORAGE_PREFIX)) return;
		$settings.set(readSettings(ctx.storage));
		refresh();
	};

	// A blur followed by a focus (iframe, native dialog) should not flicker.
	let timer = null;
	const onFocusChange = () => {
		if (timer) win.clearTimeout(timer);
		timer = win.setTimeout(() => {
			timer = null;
			refresh();
		}, 100);
	};

	ctx.addEventListener(win, "storage", onStorage);
	ctx.addEventListener(win, "focus", onFocusChange);
	ctx.addEventListener(win, "blur", onFocusChange);
	if (doc) ctx.addEventListener(doc, "visibilitychange", onFocusChange);
	ctx.setInterval(refresh, 30_000); // quiet-hours boundaries and the status line
	ctx.onDispose(() => {
		if (timer) win.clearTimeout(timer);
		if (testTimer) win.clearTimeout(testTimer);
		s.testing = false;
		if (s.gainNow === gainNow) s.gainNow = null;
	});

	let testTimer = null;
	const test = () => {
		playTest(win);
		if (testTimer) win.clearTimeout(testTimer);
		testTimer = win.setTimeout(() => {
			testTimer = null;
			s.testing = false;
			refresh();
		}, 1500); // the test ignores focus; restore after it
	};

	return { $settings, $live, update, test, gainNow, win };
}

// ---- copy -------------------------------------------------------------------

const EN = {
	title: "Hush",
	subtitle: "Volume of Hermes's own sounds: completion, wake chime and thinking.",
	unaffected: "Radio, voice replies and system notification banners are not affected.",
	test: "Test",
	volume: "Volume",
	volumeDesc: "100% is Hermes's original level.",
	volumeAria: "Hermes sound volume",
	mute: "Mute Hermes sounds",
	muteDesc: "Silences only the sounds above.",
	quietGroup: "Quiet hours",
	quietDesc: "Turn sounds down at night.",
	quietEnable: "Use quiet hours",
	quietWindow: "From – to",
	quietWindowDesc: "Local time. Same start and end means off.",
	quietFrom: "Quiet hours start",
	quietTo: "Quiet hours end",
	quietLevel: "Volume during quiet hours",
	quietLevelDesc: "A share of the volume above. 0% is silent.",
	quietLevelAria: "Volume during quiet hours",
	focusGroup: "While Hermes has focus",
	focusDesc: "Sounds matter most when you are in another app.",
	focusRow: "When a Hermes window has focus",
	focusRowDesc: "Focus means this window is active, not the preview pane or DevTools.",
	always: "Same",
	lower: "Lower",
	background: "Silent",
	syncNote: "Changes apply to every open Hermes window on this device.",
	muted: "Muted",
	muteShort: "Mute",
	off: "Off",
	playingAt: (p) => `Playing at ${p}% of original`,
	quietUntil: (t, l) => `quiet hours until ${t} (${l}%)`,
	focusLower: "lower while focused",
	focusSilent: "silent while focused",
	allSettings: "All settings",
	chipTitle: "Hermes sound volume",
};
const IT = {
	...EN,
	title: "Hush",
	subtitle: "Volume dei suoni di Hermes: completamento, chime di attivazione e attesa.",
	unaffected: "Radio, risposte vocali e banner di notifica del sistema non cambiano.",
	test: "Prova",
	volume: "Volume",
	volumeDesc: "100% è il livello originale di Hermes.",
	volumeAria: "Volume dei suoni di Hermes",
	mute: "Silenzia i suoni di Hermes",
	muteDesc: "Silenzia solo i suoni qui sopra.",
	quietGroup: "Ore silenziose",
	quietDesc: "Abbassa i suoni di notte.",
	quietEnable: "Usa le ore silenziose",
	quietWindow: "Dalle – alle",
	quietWindowDesc: "Ora locale. Inizio e fine uguali: disattivate.",
	quietFrom: "Inizio ore silenziose",
	quietTo: "Fine ore silenziose",
	quietLevel: "Volume nelle ore silenziose",
	quietLevelDesc: "Una parte del volume sopra. 0% è silenzio.",
	quietLevelAria: "Volume nelle ore silenziose",
	focusGroup: "Con Hermes in primo piano",
	focusDesc: "I suoni servono soprattutto quando sei in un'altra app.",
	focusRow: "Quando una finestra di Hermes è attiva",
	focusRowDesc: "Attiva significa questa finestra, non il pannello di anteprima o DevTools.",
	always: "Uguale",
	lower: "Più basso",
	background: "Muto",
	syncNote: "Le modifiche valgono per tutte le finestre di Hermes aperte su questo dispositivo.",
	muted: "Silenziato",
	muteShort: "Muto",
	off: "Off",
	playingAt: (p) => `Volume al ${p}% dell'originale`,
	quietUntil: (t, l) => `ore silenziose fino alle ${t} (${l}%)`,
	focusLower: "più basso in primo piano",
	focusSilent: "muto in primo piano",
	allSettings: "Tutte le impostazioni",
	chipTitle: "Volume dei suoni di Hermes",
};
const LOCALES = { en: EN, it: IT };

/** One plain status line: "300% · Quiet hours until 08:00". */
export function statusLine(t, st, live) {
	if (st.muted) return t("muted");
	const now = new Date(live.now);
	const pct = Math.round(effectiveGain(st, now, live.focused) * 100);
	const parts = [t("playingAt", pct)];
	if (inQuietHours(st, now)) parts.push(t("quietUntil", st.quietEnd, st.quietLevel));
	if (live.focused && st.focusMode === "lower") parts.push(t("focusLower"));
	if (live.focused && st.focusMode === "background") parts.push(t("focusSilent"));
	return parts.join(" · ");
}

/**
 * Compact state as icon badges: [{kind, tone, text, tip}].
 *   volume: speaker + effective % (red "off" when muted)
 *   quiet:  moon + end time (yellow)
 *   focus:  window + factor (only while this window has focus and a rule applies)
 */
export function statusBadges(t, st, live) {
	if (st.muted) return [{ kind: "muted", tone: "muted", text: t("off"), tip: t("muted") }];
	const now = new Date(live.now);
	const pct = Math.round(effectiveGain(st, now, live.focused) * 100);
	const quiet = inQuietHours(st, now);
	const out = [{ kind: "volume", tone: quiet ? "quiet" : "active", text: `${pct}%`, tip: t("playingAt", pct) }];
	if (quiet) out.push({ kind: "quiet", tone: "quiet", text: `→${st.quietEnd}`, tip: t("quietUntil", st.quietEnd, st.quietLevel) });
	if (live.focused && st.focusMode !== "always") {
		out.push({
			kind: "focus",
			tone: "neutral",
			text: st.focusMode === "lower" ? `${Math.round(LOWER_FACTOR * 100)}%` : t("off"),
			tip: t(st.focusMode === "lower" ? "focusLower" : "focusSilent"),
		});
	}
	return out;
}

const KIND_ICON = { volume: "Volume2", muted: "VolumeX", quiet: "Moon", focus: "AppWindow" };

function KindIcon({ kind, tone }) {
	const Icon = icons[KIND_ICON[kind]];
	return jsx("span", {
		"aria-hidden": true,
		className: `sv-chip-icon sv-chip-icon--${tone || "neutral"}`,
		children: Icon ? jsx(Icon, { className: "size-3.5" }) : null,
	});
}

function Badges({ t, st, live }) {
	return jsx("span", {
		className: "sv-badges",
		role: "status",
		"data-testid": "hush-status",
		children: statusBadges(t, st, live).map((b) =>
			jsxs("span", {
				className: "sv-badge",
				title: b.tip,
				children: [jsx(KindIcon, { kind: b.kind, tone: b.tone }), jsx("span", { children: b.text }), jsx("span", { className: "sv-sr", children: b.tip })],
			}, b.kind),
		),
	});
}

function Titled({ kind, children }) {
	return jsxs("span", { className: "sv-titled", children: [jsx(KindIcon, { kind }), children] });
}

// ---- UI ---------------------------------------------------------------------

const CSS = `
.sv-hero{display:flex;align-items:center;gap:16px;margin-bottom:24px}
.sv-art{flex:none;width:72px;height:72px;border-radius:16px;object-fit:cover;border:1px solid var(--ui-stroke-tertiary);background:#0d1117}
.sv-art-sm{width:36px;height:36px;border-radius:9px}
.sv-hero-text{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.sv-hero-title{font-size:15px;font-weight:600;color:var(--ui-text-primary,inherit)}
.sv-muted{color:var(--ui-text-tertiary);font-size:12px;line-height:16px}
.sv-status{color:var(--ui-text-secondary,inherit);font-size:12px;font-variant-numeric:tabular-nums}
.sv-range{display:flex;align-items:center;gap:10px}
.sv-range input[type=range]{width:160px;height:4px;cursor:pointer;appearance:none;-webkit-appearance:none;border-radius:999px;background:var(--ui-stroke-tertiary);accent-color:var(--dt-primary,var(--ui-accent))}
.sv-range input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;border-radius:50%;background:var(--dt-primary,var(--ui-accent,#888));border:2px solid var(--ui-bg-primary,#fff)}
.sv-range input[type=range]:disabled{opacity:.5;cursor:default}
.sv-value{width:44px;text-align:right;font-variant-numeric:tabular-nums;font-size:12px;color:var(--ui-text-secondary,inherit)}
.sv-times{display:flex;align-items:center;gap:6px}
.sv-times input{width:112px}
.sv-classic-group{display:flex;flex-direction:column;gap:8px;margin-bottom:20px}
.sv-classic-group>h3{font-size:13px;font-weight:600}
.sv-footnote{margin-top:16px}
.sv-badges{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font-size:12px;font-variant-numeric:tabular-nums;color:var(--ui-text-secondary,inherit)}
.sv-badge{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.sv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.sv-titled{display:inline-flex;align-items:center;gap:6px}
.sv-chip-icon--neutral{color:var(--ui-text-tertiary,inherit)}
.sv-panel{width:200px;max-width:calc(100vw - 24px);box-sizing:border-box;display:flex;flex-direction:column;gap:12px;padding:4px}
.sv-panel-head{display:flex;align-items:center;gap:10px}
.sv-panel-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}
.sv-panel .sv-range{gap:8px;min-width:0}
.sv-panel .sv-range input[type=range]{flex:1 1 auto;width:auto;min-width:0}
.sv-panel .sv-value{width:36px;flex:none}
.sv-panel-row>*:last-child{flex:none}
.sv-panel-actions{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px}
.sv-chip-label{font-variant-numeric:tabular-nums}
.sv-chip-icon{display:inline-flex;align-items:center}
.sv-chip-icon--muted{color:var(--ui-red,#e5484d)}
.sv-chip-icon--quiet{color:var(--ui-yellow,#e2b714)}
.sv-chip-icon--active{color:var(--ui-green,#30a46c)}
@media (pointer:coarse){.sv-range input[type=range]{height:24px}}
`;

function useRt(rt) {
	return { st: useValue(rt.$settings), live: useValue(rt.$live), t: usePluginI18n(ID) };
}

function Group({ portal, title, description, children }) {
	if (!portal) {
		return jsxs("div", {
			className: "sv-classic-group",
			children: [jsx("h3", { children: title }), description && jsx("p", { className: "sv-muted", children: description }), ...children],
		});
	}
	return jsxs("section", {
		className: "portal-section global-settings-section",
		"data-slot": "portal-section",
		children: [
			jsxs("div", {
				className: "portal-section-head global-settings-section-head",
				"data-slot": "portal-section-head",
				children: [jsx("h3", { children: title }), description && jsx("p", { className: "portal-section-description", children: description })],
			}),
			jsx("div", { className: "portal-card global-settings-card", "data-slot": "portal-card", children }),
		],
	});
}

function Range({ value, min, max, step, onChange, label, disabled, testId }) {
	return jsxs("div", {
		className: "sv-range",
		children: [
			jsx("input", {
				"aria-label": label,
				"data-slot": "slider",
				disabled,
				max,
				min,
				onChange: (e) => onChange(Number(e.target.value)),
				step,
				type: "range",
				value,
			}),
			jsx("span", { className: "sv-value", "data-testid": testId, children: `${value}%` }),
		],
	});
}

function TimeInput({ value, label, disabled, onChange }) {
	return jsx(Input, {
		"aria-label": label,
		disabled,
		onChange: (e) => {
			// A cleared field returns "": keep the stored time.
			if (TIME_RE.test(e.target.value)) onChange(e.target.value);
		},
		type: "time",
		value,
	});
}

function VolumePage({ rt }) {
	const { st, live, t } = useRt(rt);
	const portal = usePortalShell();
	const set = rt.update;

	const hero = jsxs("div", {
		className: "sv-hero",
		children: [
			jsx("img", { alt: "", "aria-hidden": true, className: "sv-art", src: ART }),
			jsxs("div", {
				className: "sv-hero-text",
				children: [
					jsx("span", { className: "sv-hero-title", children: t("title") }),
					jsx("span", { className: "sv-muted", children: t("subtitle") }),
					jsx(Badges, { live, st, t }),
					jsx("span", { className: "sv-muted", children: statusLine(t, st, live) }),
				],
			}),
			jsx(Button, { onClick: rt.test, size: "sm", variant: "outline", children: t("test") }),
		],
	});

	const volume = jsx(Group, {
		portal,
		title: jsx(Titled, { kind: "volume", children: t("volume") }),
		children: [
			jsx(ListRow, {
				key: "gain",
				title: t("volume"),
				description: t("volumeDesc"),
				action: jsx(Range, { label: t("volumeAria"), max: MAX, min: MIN, onChange: (v) => set("gain", v), step: STEP, testId: "hush-value", value: st.gain }),
			}),
			jsx(ToggleRow, { key: "mute", checked: st.muted, description: t("muteDesc"), label: t("mute"), onChange: (v) => set("muted", v) }),
		],
	});

	const quiet = jsx(Group, {
		portal,
		title: jsx(Titled, { kind: "quiet", children: t("quietGroup") }),
		description: t("quietDesc"),
		children: [
			jsx(ToggleRow, { key: "q", checked: st.quietEnabled, label: t("quietEnable"), onChange: (v) => set("quietEnabled", v) }),
			jsx(ListRow, {
				key: "w",
				title: t("quietWindow"),
				description: t("quietWindowDesc"),
				action: jsxs("div", {
					className: "sv-times",
					children: [
						jsx(TimeInput, { disabled: !st.quietEnabled, label: t("quietFrom"), onChange: (v) => set("quietStart", v), value: st.quietStart }),
						jsx("span", { className: "sv-muted", children: "–" }),
						jsx(TimeInput, { disabled: !st.quietEnabled, label: t("quietTo"), onChange: (v) => set("quietEnd", v), value: st.quietEnd }),
					],
				}),
			}),
			jsx(ListRow, {
				key: "l",
				title: t("quietLevel"),
				description: t("quietLevelDesc"),
				action: jsx(Range, { disabled: !st.quietEnabled, label: t("quietLevelAria"), max: 100, min: 0, onChange: (v) => set("quietLevel", v), step: 5, value: st.quietLevel }),
			}),
		],
	});

	const focus = jsx(Group, {
		portal,
		title: jsx(Titled, { kind: "focus", children: t("focusGroup") }),
		description: t("focusDesc"),
		children: [
			jsx(ListRow, {
				key: "f",
				title: t("focusRow"),
				description: t("focusRowDesc"),
				action: jsx(SegmentedControl, {
					onChange: (v) => set("focusMode", v),
					options: FOCUS_MODES.map((id) => ({ id, label: t(id) })),
					value: st.focusMode,
				}),
			}),
		],
	});

	const foot = jsx("p", { className: "sv-muted sv-footnote", children: `${t("unaffected")} ${t("syncNote")}` });
	const body = [hero, volume, quiet, focus, foot];
	return jsxs("div", { className: portal ? "global-settings-overview" : undefined, children: body });
}

function ChipIcon({ rt }) {
	const st = useValue(rt.$settings);
	const live = useValue(rt.$live);
	const state = chipState(st, live);
	const Icon = state === "muted" ? icons.VolumeX : state === "quiet" && icons.Moon ? icons.Moon : icons.Volume2;
	if (!Icon) return null;
	return jsx("span", {
		className: `sv-chip-icon sv-chip-icon--${state}`,
		"data-state": state,
		children: jsx(Icon, { "aria-hidden": true, className: "size-3.5" }),
	});
}

/** Chip colour: red = muted, yellow = quiet hours, green = active. */
export function chipState(st, live) {
	if (st.muted) return "muted";
	if (inQuietHours(st, new Date(live.now))) return "quiet";
	return "active";
}

function ChipLabel({ rt }) {
	const st = useValue(rt.$settings);
	return st.muted ? null : jsx("span", { className: "sv-chip-label", children: `${st.gain}%` });
}

function ChipPanel({ rt, close }) {
	const { st, live, t } = useRt(rt);
	return jsxs("div", {
		className: "sv-panel",
		children: [
			jsxs("div", {
				className: "sv-panel-head",
				children: [
					jsx("img", { alt: "", "aria-hidden": true, className: "sv-art sv-art-sm", src: ART }),
					jsxs("div", {
						className: "sv-hero-text",
						children: [jsx("span", { className: "sv-hero-title", children: t("title") }), jsx(Badges, { live, st, t })],
					}),
				],
			}),
			jsx(Range, { label: t("volumeAria"), max: MAX, min: MIN, onChange: (v) => rt.update("gain", v), step: STEP, value: st.gain }),
			jsxs("label", {
				className: "sv-panel-row",
				children: [jsx("span", { children: t("muteShort") }), jsx(Switch, { "aria-label": t("mute"), checked: st.muted, onCheckedChange: (v) => rt.update("muted", v === true) })],
			}),
			jsxs("div", {
				className: "sv-panel-actions",
				children: [
					jsx(Button, { onClick: rt.test, size: "sm", variant: "outline", children: t("test") }),
					jsx(Button, {
						onClick: () => {
							close?.();
							host?.navigate?.(pluginSettingsHref(ID));
						},
						size: "sm",
						variant: "ghost",
						children: t("allSettings"),
					}),
				],
			}),
		],
	});
}

/** One-time copy of settings saved under the pre-release id; never overwrites. */
export function migrateLegacy(win, storage) {
	let ls;
	try {
		ls = win.localStorage;
	} catch {
		return;
	}
	if (!ls || !storage) return;
	for (const key of Object.keys(DEFAULTS)) {
		if (storage.get(key, undefined) !== undefined) continue;
		const raw = ls.getItem(LEGACY_PREFIX + key);
		if (raw === null) continue;
		try {
			storage.set(key, validate(key, JSON.parse(raw)));
		} catch {}
	}
}

export default {
	id: ID,
	name: "Hush",
	version: VERSION,
	description: "Volume, quiet hours and focus rules for Hermes's own sounds.",
	register(ctx) {
		const win = globalThis.window;
		if (!win) return;
		ctx.i18n?.register?.(LOCALES);
		migrateLegacy(win, ctx.storage);
		const t = (k) => ctx.i18n?.t?.(k) || EN[k];

		const style = win.document.createElement("style");
		style.dataset.plugin = ID;
		style.textContent = CSS;
		win.document.head.append(style);
		ctx.onDispose(() => style.remove());

		const rt = createRuntime(ctx, win);
		ctx.onDispose(install(win, rt.gainNow()));

		ctx.registerSettingsPage?.({
			icon: "unmute",
			id: "volume",
			order: 50,
			render: () => jsx(VolumePage, { rt }),
			title: t("title"),
		});

		ctx.register({
			id: "chip",
			area: STATUSBAR_AREAS.right,
			order: 20,
			data: {
				id: `${ID}.chip`,
				variant: "menu",
				icon: jsx(ChipIcon, { rt }),
				label: jsx(ChipLabel, { rt }),
				title: t("chipTitle"),
				toggleLabel: t("title"),
				menuContent: (close) => jsx(ChipPanel, { rt, close }),
			},
		});
	},
};
