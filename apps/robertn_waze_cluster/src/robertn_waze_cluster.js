// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Robert Nisipeanu
/**
 * robertn_waze_cluster - the control panel for the native
 * waze-on-cluster tool, which puts the CarPlay cluster map on the instrument
 * cluster. It drives the tool entirely from the HMI, so no shell is needed.
 *
 * The main page starts with Map display: Show on (Cluster, HUD, both or
 * Off), the standalone Cluster map layout and the cluster map status. A
 * status row shows when the layout picker is unavailable. Hosted presets
 * fit within the cluster style’s window. HUD controls follow while the HUD map is on, then General,
 * CarPlay, Android Auto and any restart prompt. General: the Own
 * settings for this driver checkbox (profile_sync.js; greyed while no driver
 * profile is detected), the Hide
 * BMW's turn box checkbox (the render's setting; a press asks the render to
 * flip it), Logs. While any driver has own settings, Show on and the HUD's
 * checkbox, slider and position buttons are greyed until the driver profile
 * is settled (profile_sync.js), and the line under Own settings says when
 * it cannot be read. HUD: HUD map (the map
 * on the HUD), the Keep HUD map over BMW's pop-ups checkbox, the Size
 * slider, Position with Move left, Move right, Move up, Move down and
 * Centre; the checkbox, the slider and the position buttons are greyed
 * while the HUD is off or disabled after errors. CarPlay and Android Auto
 * have the same rows: Status, Patch, Remove patch; CarPlay adds CarPlay
 * Wi-Fi (the band, 5 GHz or 2.4 GHz) and, on 2.4 GHz, the line under it;
 * Android Auto adds Zoom with Zoom out and Zoom in, and the Hide phone's
 * turn card checkbox. Info rows read "Name: Value"; every on/off setting is
 * a checkbox. One that cannot act now is greyed, and while patchd runs any
 * operation every operation is. Conditional status rows include the line
 * under Own settings while the driver
 * profile cannot be read; the line under the turn card's rows while a
 * cluster setting keeps the card's manoeuvres away (it names the setting to
 * change); CarPlay Wi-Fi while CarPlay runs over Wi-Fi
 * and patchd knows the band, and its line on 2.4 GHz, CarPlay's last two
 * (only Android Auto's rows move); Restart head unit while a written change
 * waits for the next head-unit start, and the Restart row while it has
 * something to say, the page's last two (no row moves). Once patched, the
 * render puts the map on the cluster whenever the phone streams it, with no
 * button.
 *
 * The Logs page (logs_control.js): Start capture and the Capture row, Save
 * logs and the Saved logs row, the QR code of the address a phone on the
 * car's hotspot downloads the saved archives from, that address, and the
 * archives. The app holds the logs socket while the page is visible; the QR
 * code is a PNG in QR_DIR (RAM), replaced when the address changes.
 *
 * CarPlay's Patch button is enabled for an unpatched or unknown state and Remove
 * patch for a patch, both only with no change pending (waze_cluster_control.js
 * canEnable/canDisable). Android Auto's rows are offered also while one of
 * its changes waits for the next head-unit start, which applies the last:
 * Patch over a waiting Remove patch, Remove patch over a waiting change of
 * the patch, Zoom and the turn card while the patch is planned
 * (canEnableAa, canDisableAa, canZoom, canToggleCard);
 * capture is enabled while the patch daemon is
 * reachable. The app connects both sockets while one of its pages is visible
 * and closes them when it is hidden or the app shuts down; the tools keep
 * running. Moving between its pages hides one before the other shows, so a
 * hide counts only after HIDE_SETTLE_MS. waze_cluster_control.js holds the
 * protocol.
 *
 * Every word on both pages is in the HMI's display language (src/i18n.js),
 * read from HMIContext at start and on each change, which writes every row
 * again; English until then, and without it. The tile's name and the Logs
 * page's title are string ids the HMI shows itself (the RHMI text files).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const someipBuilders = require('oap-sdk/src/someip/someipBuilders');
const i18n = require('./i18n.js');
const { WazeClusterControl, ZOOM_STEP, SHOWN_ON } = require('./waze_cluster_control.js');
const { LogsControl, ROWS: LOGS_ROWS } = require('./logs_control.js');
const { ProfileSync, sessionReader } = require('./profile_sync.js');

let qrPngFn = null;
function getQrPng() {
    if (!qrPngFn) {
        qrPngFn = require('./qr.js').qrPng;
    }
    return qrPngFn;
}

const logger = logging.getSDKLogger();

const STATE_NAME = 'ST_OnlineApps_WazeCluster';
const STATUS_NAME = 'wocStatus';
const MAP_NAME = 'wocMap';
const ENABLE_NAME = 'wocEnable';
const DISABLE_NAME = 'wocDisable';
const RESTART_NAME = 'wocRestart';
const RESTART_STATUS_NAME = 'wocRestartStatus';
const WIFI_NAME = 'wocWifi';
const WIFI_HINT_NAME = 'wocWifiHint';
const AA_STATUS_NAME = 'wocAaStatus';
const AA_ENABLE_NAME = 'wocAaEnable';
const AA_DISABLE_NAME = 'wocAaDisable';
const AA_ZOOM_NAME = 'wocAaZoom';
const AA_ZOOM_OUT_NAME = 'wocAaZoomOut';
const AA_ZOOM_IN_NAME = 'wocAaZoomIn';
const AA_CARD_NAME = 'wocAaCard';
const GUIDE_NAME = 'wocGuide';
const TURN_CARD_NAME = 'wocTurnCard';
const TURN_CARD_SHOW_NAME = 'wocTurnCardShow';
const TURN_CARD_HINT_NAME = 'wocTurnCardHint';
const HEAD_DISPLAY_NAME = 'wocHeadDisplay';
const HEAD_GENERAL_NAME = 'wocHeadGeneral';
const HEAD_HUD_NAME = 'wocHeadHud';
const HUD_NAME = 'wocHud';
const HUD_KEEP_NAME = 'wocHudKeep';
const SHOW_ON_NAME = 'wocShowOn';
const CLUSTER_LAYOUT_NAME = 'wocClusterLayout';
const RESET_VIEW = 'wocResetView';
const CLUSTER_SIZE_NAME = 'wocClusterSize';
const CLUSTER_POSITION_NAME = 'wocClusterPosition';
const CLUSTER_LAYOUT_STATUS_NAME = 'wocClusterLayoutStatus';
const PROFILE_NAME = 'wocProfile';
const PROFILE_STATUS_NAME = 'wocProfileStatus';
const HUD_SIZE_NAME = 'wocHudSize';
const HUD_POS_NAME = 'wocHudPos';
const HUD_MOVE_NAMES = { left: 'wocHudLeft', right: 'wocHudRight', up: 'wocHudUp', down: 'wocHudDown' };
const HUD_CENTRE_NAME = 'wocHudCentre';
const CAPTURE_NAME = 'wocCapture';
const CAPTURE_STATUS = 'wocCaptureStatus';
const LOGS_NAME = 'wocLogs';
const LOGS_STATE = 'ST_OnlineApps_WazeClusterLogs';
const LOGS_SAVE = 'wocLogsSave';
const LOGS_STATUS = 'wocLogsStatus';
const LOGS_QR = 'wocLogsQr';
const LOGS_URL = 'wocLogsUrl';
const LOGS_ROW_NAMES = Array.from({ length: LOGS_ROWS }, (_, i) => `wocLogsRow${i + 1}`);
const ROW_CHARS = 90;
const PRESS_DEDUPE_MS = 400;
const ZOOM_DEDUPE_MS = 100;
const OUT = 'wocMapOut', IN = 'wocMapIn';
const STANDALONE = 'wocStandalone';
const COMPARE = 'wocCompare', COMPARISON_RESULT = 'wocComparisonResult';
const { SceneComparison, placement } = require('./scene_comparison.js');
const MAP_OPTIONS = 'wocMapOptions', SIZE_LIST = 'wocMapSizeList';
const MAP_SECTIONS = ['all', 'appearance', 'placement', 'zoom'];
const STYLE_CHOICES = [
    ['wocShape', 'shape', 'map_shape', [0, 1, 2, 3]],
    ['wocFeather', 'feather', 'map_feather', [0, 36, 52, 84, 160]],
    ['wocCardSize', 'scale', 'card_scale', [80, 100, 110, 125]],
    ['wocCardAlign', 'align', 'card_align', [0, 1, 2]]
];
const HIDE_SETTLE_MS = 800;
const LANG_INIT_WAIT_MS = 150;
const HMI_CONTEXT = ['de.bmw.infotainment.hmi.hmicontext.HMIContext', 'HMI_CID'];
const { t } = i18n;
const MguPage = require('./mgu_page.js');
/* a choice made on the full-screen page shows at once, until the service says the same or this long */
const PAGE_ASKED_MS = 3000;
const FEATHERS = [0, 36, 52, 84, 160], CARD_SCALES = [80, 100, 110, 125];
/* The words a patch's state is said in (waze_cluster_control.js), each with what the page says for it by
 * its English: the page's atlas has the short ones ready, and a longer reason shows as the short word
 * nearest it (the list has it whole). */
const PATCH_STATES = () => [[t('Patched'), 'Patched'], [t('Not patched'), 'Not patched'], [t('Partly patched'), 'Partly patched'],
    [t('Patching…'), 'Patching…'], [t('Removing patch…'), 'Removing patch…'], [t('Patched after restart'), 'Patched after restart'],
    [t('Removed after restart'), 'Removed after restart'], [t('Removed'), 'Removed'], [t('Update needed'), 'Update needed'],
    [t('Failed'), 'Failed'], [t('Not supported on this head unit'), 'Not supported on this head unit'], [t('Built in'), 'Built in'],
    [t('Changed by another tool'), 'Changed by another tool'], [t('Connecting…'), 'Connecting…'], [t('Unavailable'), 'Unavailable'],
    [t('Removed — head unit kept restarting'), 'Removed'], [t('Removed — Android Auto crashed'), 'Removed'],
    [t('Failed — press Patch to try again'), 'Failed'], [t('Not supported — no cluster display'), 'Unavailable'],
    [t('Not supported — this cluster'), 'Unavailable'], [t('Not supported — this CarPlay version'), 'Unavailable'],
    [t('Not supported — this Android Auto version'), 'Unavailable']];
const OVERVIEW_STATE = 'ST_OnlineApps_WazeClusterOverview';
const OVERVIEW = 'wocOverview', OV_DOWN = 'wocZoomDown', OV_UP = 'wocZoomUp';
const OV_SETTINGS = 'wocSettings', OV_LOGS = 'wocOverviewLogs', MAP_ZOOM = 'wocClusterZoom';
const QR_DIR = path.join(fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir(),
    `robertn_waze_cluster_qr_${typeof process.getuid === 'function' ? process.getuid() : 'x'}`);

/* A line as one row: no line breaks, at most ROW_CHARS characters. */
function oneRow(line) {
    const flat = line.replace(/\s+/g, ' ');
    return flat.length > ROW_CHARS ? `${flat.slice(0, ROW_CHARS - 1)}…` : flat;
}

/* RHMI event values arrive as booleans, or as 1/0 on some HMIs. */
function isTrue(raw) {
    return raw === true || raw === 'true' || raw === 1 || raw === '1';
}

class WazeClusterApp extends OnlineApp {
    constructor() {
        super();
        this._state = null;
        this._rhmiReady = false;
        this._components = {};
        this._actionById = {};
        this._mapSection = 'all';
        this._lastPress = {};
        this._written = {};
        this._visible = false;
        this._pages = { main: false, logs: false, overview: false };
        this._shownPage = 'main';   /* the page last shown, which shows again when the app does */
        this._hideTimer = null;
        this._qr = { url: undefined, file: null, sequence: 0, chain: Promise.resolve() };
        this._sawForeground = false;
        this._shutdownPromise = null;
        this._previewRequest = 0;
        this._previewUnavailable = false;
        /* the app's own page over the whole screen, where the renderer can run it (src/mgu_page.js) */
        this._page = new MguPage(logger);
        this._visit = 0;
        this._pageUnfit = false;
        this._pageAsked = {};
        this._pageWish = null;
        this._page.on('ready', (ready) => {
            if (!ready && this._page.why && this._visible && !this._shutdownPromise) {
                if (this._handoff) {
                    this._handoff = false;
                    this._control.resumeMaps();
                }
                this._pageUnfit = true;
                this._pageWhy = this._page.why;
                this._render();
                if (this._pages.overview && !this._bounced) {
                    this._bounced = true;
                    this._openPage(STATE_NAME);
                }
            }
        });
        this._page.on('action', (name, value) => this._pageAction(name, value));
        this._page.on('back', () => this._openPage(STATE_NAME));
        this._page.on('logs', () => this._openPage(LOGS_STATE));
        this._comparison = new SceneComparison(() => this._renderComparison(), logger);
        this._control = new WazeClusterControl({ log: logger });
        this._control.on('change', (cause) => {
            if (cause !== 'counters') {
                this._render();
                if (this._pages.logs) this._renderComparison();
            }
        });
        this._logs = new LogsControl({ log: logger });
        this._logs.on('change', () => this._renderLogs());
        /* the map settings per driver profile, page shown or not */
        this._profiles = new ProfileSync({ control: this._control, log: logger, readProfile: sessionReader(someipBuilders, logger) });
        this._profiles.on('change', () => this._render());
        this._control.setWriteTarget(() => this._profiles.writeTarget(), (w) => this._profiles.confirmWrite(w),
            () => this._profiles.loading());
        this._control.on('refused', () => this._profiles.load());
        this._control.patch.on('connect', () => this._profiles.load());

        this.on('initialized', () => {
            this._appInitialized()
                .catch((err) => logger.error(`robertn_waze_cluster init failed: ${err && err.message}`));
        });
        this.on('shutdown', (reason) => this._handleShutdown(reason));
        this.on('error', (err) => logger.warn(`OnlineApp error: ${err && err.message}`));
        this.on('entryPointExecute', (uuid) => this._onEntryPointExecute(uuid));
        this.on('changeVisibility', (data) => {
            if (data && data.visible === false) {
                this._setVisible(false);
            }
        });
    }

    _appInitialized() {
        logger.info(`robertn_waze_cluster ${this.getAppId()} v${this._packageJson.version} starting`);
        this._profiles.start();
        if (!this.rhmiApplication) {
            logger.info('no RhmiApplication for this start reason; initializing without a screen');
            return this.initialized();
        }
        const foregroundStart = this._startedForeground();
        const langReady = this._setupLanguage();
        return this._setupRhmi(langReady)
            .then(() => this._registerEntryPoints())
            .then(() => {
                // A foreground start declares itself ACTIVE before initialized()
                // reports the first app status, so the manager keeps it running.
                if (foregroundStart) {
                    this.registerActive();
                }
                return this.initialized();
            })
            .then(() => {
                if (foregroundStart) {
                    this._sawForeground = true;
                    this._setVisible(true);
                }
                const lastUuid = this.getLastExecutedEntryPointUuid &&
                    this.getLastExecutedEntryPointUuid();
                return lastUuid ? this._onEntryPointExecute(lastUuid) : undefined;
            });
    }

    _startedForeground() {
        const FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK',
            'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];
        const data = this.getVisibilityData && this.getVisibilityData();
        const reason = (data && data.reason) || this.startReason;
        return FOREGROUND_REASONS.includes(reason);
    }

    /* ---- RHMI ---- */
    _setupRhmi(langReady) {
        const rhmi = this.rhmiApplication;
        this._state = rhmi.getByName(STATE_NAME);
        this._logsState = rhmi.getByName(LOGS_STATE);
        this._overviewState = rhmi.getByName(OVERVIEW_STATE);
        if (!this._state || !this._logsState || !this._overviewState) {
            return Promise.reject(new Error(`uiDescription has no ${STATE_NAME} or ${LOGS_STATE}`));
        }
        const names = [STATUS_NAME, MAP_NAME, RESTART_STATUS_NAME, ENABLE_NAME, DISABLE_NAME, WIFI_NAME, WIFI_HINT_NAME, AA_STATUS_NAME,
            AA_ENABLE_NAME, AA_DISABLE_NAME, AA_ZOOM_NAME, AA_ZOOM_OUT_NAME, AA_ZOOM_IN_NAME, AA_CARD_NAME, RESTART_NAME, GUIDE_NAME, TURN_CARD_NAME, TURN_CARD_SHOW_NAME, TURN_CARD_HINT_NAME,
            HEAD_DISPLAY_NAME, HEAD_GENERAL_NAME, HEAD_HUD_NAME, SHOW_ON_NAME, CLUSTER_LAYOUT_NAME, CLUSTER_SIZE_NAME, CLUSTER_POSITION_NAME, CLUSTER_LAYOUT_STATUS_NAME,
            PROFILE_NAME, PROFILE_STATUS_NAME, HUD_NAME, HUD_KEEP_NAME, HUD_SIZE_NAME, HUD_POS_NAME]
            .concat(Object.values(HUD_MOVE_NAMES), [HUD_CENTRE_NAME, CAPTURE_NAME, CAPTURE_STATUS,
                LOGS_NAME, LOGS_SAVE, LOGS_STATUS, LOGS_QR, LOGS_URL, OVERVIEW, OV_DOWN, OV_UP, OV_SETTINGS, OV_LOGS, MAP_ZOOM, RESET_VIEW, OUT, IN, MAP_OPTIONS, SIZE_LIST, STANDALONE, COMPARE, COMPARISON_RESULT], LOGS_ROW_NAMES, STYLE_CHOICES.map((e) => e[0]));
        names.forEach((name) => { this._components[name] = rhmi.getByName(name); });
        const missing = names.filter((name) => !this._components[name]);
        if (missing.length) {
            return Promise.reject(new Error(`uiDescription lacks ${missing.join(', ')}`));
        }
        this._components[SIZE_LIST].on('action', (ev) => this._press(SIZE_LIST, () => {
            if (!ev || !Number.isInteger(ev.row) || ev.row < 0 || ev.row > 10) return;
            delete this._written['cell:' + SIZE_LIST + ':SelectedItem'];
            this._control.setClusterSizeStep(ev.row);
            this._render();
        }, ev && ev.row));
        this._components[MAP_OPTIONS].on('action', (ev) => this._press(MAP_OPTIONS, () => {
            if (!ev || !Number.isInteger(ev.row) || !MAP_SECTIONS[ev.row]) return;
            this._mapSection = MAP_SECTIONS[ev.row];
            this._render();
        }, ev && ev.row));
        this._components[STANDALONE].on('action', (ev) => this._press(STANDALONE, () => {
            if (ev && (ev.row === 0 || ev.row === 1)) {
                delete this._written['cell:' + STANDALONE + ':SelectedItem'];
                this._control.setMapStyle('upper_panel', ev.row);
            }
        }, ev && ev.row));
        this._bind(OUT, () => this._control.zoomMap(-10));
        this._bind(IN, () => this._control.zoomMap(10));
        STYLE_CHOICES.forEach(([name, key, field, choices]) => {
            this._components[name].on('action', (ev) => this._press(name, () => {
                if (!ev || !Number.isInteger(ev.row) || choices[ev.row] == null) return;
                delete this._written[`cell:${name}:SelectedItem`];
                this._control.setMapStyle(key, choices[ev.row]);
            }, ev && ev.row));
        });
        this._bind(RESET_VIEW, () => this._control.resetMapView());
        this._bind(OVERVIEW, () => this._openPreview());
        this._bind(OV_SETTINGS, () => this._openPage(STATE_NAME));
        this._bind(OV_LOGS, () => this._openPage(LOGS_STATE));
        this._bind(OV_DOWN, () => this._control.zoomMap(-10));
        this._bind(OV_UP, () => this._control.zoomMap(10));
        this._components[MAP_ZOOM].on('action', (ev) => this._press(MAP_ZOOM, () => {
            delete this._written[`cell:${MAP_ZOOM}:SelectedItem`];
            if (ev && Number.isInteger(ev.row) && ev.row >= 0 && ev.row <= 6) this._control.setMapZoom(100 + 10 * ev.row);
            this._render();
        }, ev && ev.row));
        this._bind(ENABLE_NAME, () => this._control.enableMap());
        this._bind(DISABLE_NAME, () => this._control.disableMap());
        this._bind(AA_ENABLE_NAME, () => this._control.enableAa());
        this._bind(AA_DISABLE_NAME, () => this._control.disableAa());
        this._bind(AA_ZOOM_OUT_NAME, () => this._control.zoom(-ZOOM_STEP));
        this._bind(AA_ZOOM_IN_NAME, () => this._control.zoom(ZOOM_STEP));
        this._bind(AA_CARD_NAME, () => {
            /* as for the turn box: patchd's answer decides the tick */
            delete this._written[`selected:${AA_CARD_NAME}`];
            this._control.toggleCard();
        });
        this._bind(RESTART_NAME, () => this._control.requestRestart());
        this._bind(GUIDE_NAME, () => {
            /* the HMI ticks or unticks the box itself; the render's answer
             * decides what it shows */
            delete this._written[`selected:${GUIDE_NAME}`];
            this._control.toggleGuidance();
        });
        /* the turn card over the map: off, below the arrow, at the top, in turn */
        this._bind(TURN_CARD_NAME, () => this._control.nextTurnCard());
        this._bind(TURN_CARD_SHOW_NAME, () => this._control.showTurnCardExample());
        this._bind(HUD_KEEP_NAME, () => {
            /* as for the turn box: the render's answer decides the tick */
            delete this._written[`selected:${HUD_KEEP_NAME}`];
            this._control.toggleHudKeep();
            this._render();
        });
        this._bind(PROFILE_NAME, () => {
            /* as for the turn box: patchd's answer decides the tick */
            delete this._written[`selected:${PROFILE_NAME}`];
            this._profiles.setOwn(!this._profiles.own);
            this._render();
        });
        /* The HMI moves the drop-down's choice and the slider itself; the
         * control's state, as asked and then as the render says, decides
         * what they show. */
        this._components[SHOW_ON_NAME].on('action', (ev) => this._press(SHOW_ON_NAME, () => {
            delete this._written[`cell:${SHOW_ON_NAME}:SelectedItem`];
            this._control.showOn(SHOWN_ON[ev && ev.row]);
            this._render();
        }, ev && ev.row));
        this._components[CLUSTER_LAYOUT_NAME].on('action', (ev) => this._press(CLUSTER_LAYOUT_NAME, () => {
            delete this._written[`cell:${CLUSTER_LAYOUT_NAME}:SelectedItem`];
            this._control.setClusterLayout(ev && ev.row);
            this._render();
        }, ev && ev.row));
        this._components[CLUSTER_POSITION_NAME].on('action', (ev) => this._press(CLUSTER_POSITION_NAME, () => {
            delete this._written[`cell:${CLUSTER_POSITION_NAME}:SelectedItem`];
            this._control.setClusterPosition(ev && ev.row);
            this._render();
        }, ev && ev.row));
        this._components[CLUSTER_SIZE_NAME].on('changed', (step) => {
            const key = `cell:${CLUSTER_SIZE_NAME}:0:Value`;
            if (step !== this._written[key]) {
                delete this._written[key];
                this._control.setClusterSizeStep(step);
                setImmediate(() => this._render());
            }
        });
        /* the SDK writes the slider's new step after telling it: the step it
         * shows is written again after that */
        this._components[HUD_SIZE_NAME].on('changed', (step) => {
            if (step !== this._written[`cell:${HUD_SIZE_NAME}:0:Value`]) {
                logger.info(`SLIDER ${HUD_SIZE_NAME} ${step}`);
                delete this._written[`cell:${HUD_SIZE_NAME}:0:Value`];
                this._control.setHudSizeStep(step);
                setImmediate(() => this._render());
            }
        });
        Object.keys(HUD_MOVE_NAMES).forEach((dir) => this._bind(HUD_MOVE_NAMES[dir], () => this._control.moveHud(dir)));
        this._bind(HUD_CENTRE_NAME, () => this._control.centreHud());
        this._bind(CAPTURE_NAME, () => this._control.capture());
        this._bind(LOGS_NAME, () => this._openPage(LOGS_STATE));
        this._bind(LOGS_SAVE, () => this._logs.save(this._page.report()));
        this._components[COMPARE].on('action', ev => this._press(COMPARE, () => {
            if (!ev || !this._pages.logs || this._shownPage !== 'logs' || !this._visible) return;
            delete this._written['cell:' + COMPARE + ':SelectedItem'];
            this._comparison.select(ev.row, placement(this._control));
            this._renderComparison();
        }, ev && ev.row));
        // Presses also arrive as the application's raw 'userEvent'; both paths
        // land in _press, which keeps a press delivered twice to one.
        rhmi.on('userEvent', (ev) => {
            const entry = ev && ev.eventType === 'ACTION' && this._actionById[Number(ev.sourceId)];
            if (entry) {
                this._press(entry.name, entry.handler);
            }
        });
        rhmi.on('applicationStackChanged', (stack) => {
            // The app holds the foreground while the stack has a ROOT_APP slot;
            // the empty stack seen during startup is ignored.
            const keys = stack && typeof stack === 'object' ? Object.keys(stack) : [];
            if (!keys.length) {
                return;
            }
            if (Object.prototype.hasOwnProperty.call(stack, 'ROOT_APP')) {
                this._sawForeground = true;
                this._setVisible(true);
            } else if (this._sawForeground) {
                this._setVisible(false);
            }
        });
        rhmi.on('restoreHmi', () => {
            logger.info('RESTORE_HMI: re-pushing page content');
            this._written = {};
            this._qr.url = undefined;
            this._render();
            this._renderLogs();
        });
        this._state.on('visible', (event) => this._pageVisible('main', isTrue(event && event.visible)));
        this._logsState.on('visible', (event) => this._pageVisible('logs', isTrue(event && event.visible)));
        this._overviewState.on('visible', (event) => this._pageVisible('overview', isTrue(event && event.visible)));
        this._removeStaleQr();
        const waitLang = langReady ? Promise.race([langReady, new Promise((resolve) => {
            const tm = setTimeout(resolve, LANG_INIT_WAIT_MS);
            if (tm.unref) {
                tm.unref();
            }
        })]) : Promise.resolve();
        return Promise.all([this._state.updateResources(), this._logsState.updateResources(), this._overviewState.updateResources(), waitLang]).then(() => {
            logger.info(`page ready: ${names.length} components found`);
            this._rhmiReady = true;
            this._render();
            this._renderLogs();
        });
    }

    /* The words follow the HMI's display language: read at start and on
     * each change; English until then, and without it. Never holds up the
     * start. */
    _setupLanguage() {
        logger.info(`languages: en ${i18n.codes().join(' ')}`);
        const [iface, instance] = HMI_CONTEXT;
        let proxy;
        return Promise.resolve()
            .then(() => someipBuilders.buildTypedProxy(iface, instance))
            .then((p) => { proxy = p; return proxy.init(); })
            .then(() => proxy.waitUntilAvailable())
            .then(() => proxy.currentDisplayLanguage.subscribe((v) => this._displayLanguage(v)))
            .then(() => proxy.currentDisplayLanguage.getValue())
            .then((v) => this._displayLanguage(v))
            .catch((err) => logger.warn(`display language unavailable from ${iface}: ${err && err.message}`));
    }

    _displayLanguage(value) {
        if (i18n.setHmiLanguage(value)) {
            logger.info(`display language ${value}: ${i18n.language()}`);
            this._page.relabel();
            if (this._rhmiReady) {
                this._render();
                this._renderLogs();
            }
        }
    }

    _bind(name, handler) {
        const comp = this._components[name];
        let id = null;
        try {
            id = comp.getId();
        } catch (e) {
            id = null;
        }
        if (id !== null) {
            this._actionById[Number(id)] = { name, handler };
        }
        logger.info(`BIND OK: ${name} (id ${id})`);
        comp.on('action', () => this._press(name, handler));
    }

    _press(name, handler, row) {
        // A touch-only session leaves the knob with BMW. Never run an
        // action from the invisible four-button state underneath the page.
        if (this._page.visible || this._page.wanted ||
            (!this._pages.overview && [OV_DOWN, OV_UP, OV_SETTINGS, OV_LOGS].includes(name))) {
            // A second event from the covered menu is never permission
            // to switch the screen. All options has its own touch target.
            return;
        }
        const now = Date.now();
        const last = this._lastPress[name];
        // A different menu choice is a new action, even in the duplicate delivery window.
        const interval = name === OV_DOWN || name === OV_UP || name === OUT || name === IN ? ZOOM_DEDUPE_MS : PRESS_DEDUPE_MS;
        // A size change or a profile switch can move an absolute menu choice
        // back to another row. Selecting the old row again must take effect.
        const selected = this._written['cell:' + name + ':SelectedItem'];
        const stillSelected = !Number.isInteger(row) || selected === undefined || selected === row;
        if (last && last.row === row && stillSelected && now >= last.at && now - last.at < interval) {
            return;
        }
        this._lastPress[name] = { at: now, row };
        logger.info(`BUTTON ACTION ${name}`);
        try {
            handler();
        } catch (err) {
            logger.warn(`${name} failed: ${err && err.message}`);
        }
    }

    /* The app manager inserts the public tile from application.json, with its
     * name and icon from the manager's own bundles, and hands it to the app at
     * start; the SDK emits 'entryPointExecute' on a tap. The app leaves the
     * name and icon alone: its own bundles end with its process, and a tile
     * pointing at them shows no name once the manager stops the app. */
    _registerEntryPoints() {
        const descriptions = (this.appDescription &&
            this.appDescription.application.entryPoints) || [];
        const ours = this.getEntryPoints().find(
            (ep) => descriptions.some((d) => d.uuid === ep.getDescription().uuid));
        if (!ours) {
            return Promise.reject(new Error('no entry point handed over by the manager'));
        }
        const description = ours.getDescription();
        this._entryUuid = description.uuid;
        return ours.init()
            .then(() => this._mapEntry(this._page.present()))
            .then(() => ours.setAvailability('ENABLED'))
            .then(() => logger.info(`entry point ${description.name} ENABLED`));
    }

    /* What the tile opens: the full-screen page's own state where a renderer is there to draw it
     * (so the settings list is never seen on the way), the settings list anywhere else. Mapped at
     * start from whether the renderer's socket is there, and again whenever a visit finds otherwise. */
    _mapEntry(page) {
        if (!this._entryUuid || this._shutdownPromise) return Promise.resolve();
        // Some managers accept the initial mapping but refuse a later change.
        // Only use a mapping the manager confirmed. Serialize racing probes.
        const map = async () => {
            if (this._entryPage === page || this._shutdownPromise) return;
            try {
                await this.rhmiApplication.mapEntryState(this._entryUuid, page ? this._overviewState : this._state);
                this._entryPage = page;
                logger.info(`the tile opens ${page ? 'the full-screen page' : 'the settings list'}`);
            } catch (err) {
                logger.warn(`mapEntryState failed: ${err && err.message}`);
                if (this._entryPage !== undefined) return;
                if (!page) throw err;
                await this.rhmiApplication.mapEntryState(this._entryUuid, this._state);
                this._entryPage = false;
            }
        };
        this._mapping = (this._mapping || Promise.resolve()).then(map, map);
        return this._mapping;
    }

    _onEntryPointExecute(uuid) {
        if (this._shutdownPromise || !this.rhmiApplication || !uuid) {
            return Promise.resolve();
        }
        // Repeated selection of the tile already in front must not tear
        // down the display, re-register the state or reopen the old menu.
        if (this._visible && this._pages.overview && this._page.visible && this._page.front) return Promise.resolve();
        this._sawForeground = true;
        /* the tile opens the first page, whichever page the app was left on;
         * its stack change may have come first and opened the Logs page's socket */
        const page = !!this._entryPage;
        this._shownPage = page ? 'overview' : 'main';
        this._bounced = false;
        this._pages.logs = false;
        this._logs.close();
        this._setVisible(true);
        this._previewRequest++;
        this._previewUnavailable = false;
        this._pages.overview = false;
        this._page.close();
        this._pageUnfit = false;
        this._render();
        // Open the native state first. Its visible event can start the
        // handshake immediately, even before openEntryState resolves.
        const visit = ++this._visit;
        return Promise.resolve().then(() => this.rhmiApplication.openEntryState(uuid))
            .catch((err) => logger.warn(`openEntryState failed: ${err && err.message}`))
            .then(() => {
                if (visit !== this._visit || this._shutdownPromise || !this._visible) return;
                if (!page) return this._openFirst();
                if (!this._pages.overview) return this._pageFits();
            });
    }

    /* Ask once per visit unless the driver chooses Retry page. */
    async _pageFits() {
        if (this._page.ready) return true;
        if (this._pageUnfit) return false;
        const visit = this._visit;
        let fits = false;
        try {
            fits = await this._page.probe(this.getAppId());
        } catch (err) {
            logger.warn(`Maps page failed: ${err && err.message}`);
        }
        if (visit !== this._visit || this._shutdownPromise) return false;
        this._pageUnfit = !fits;
        const why = this._page.why;
        if (!fits && why && why !== this._pageWhy) logger.warn('Maps page not shown: ' + why);
        this._pageWhy = fits ? null : why;
        this._renderOverviewLink();
        this._mapEntry(fits);
        return fits;
    }

    /* The page's own state shows: the page over it. Where the renderer cannot run the page the
     * settings list opens instead, once a visit - back from the list then rests on this state's
     * own four buttons, and back again leaves the app (never a state that cannot be left). */
    async _showPage() {
        if (this._page.ready) return this._renderPage();
        const visit = this._visit;
        const fits = await this._pageFits();
        if (visit !== this._visit || !this._pages.overview || this._shutdownPromise) return;
        if (fits) return this._renderPage();
        if (this._bounced) return;
        this._bounced = true;
        return this._openPage(STATE_NAME);
    }

    async _openFirst() {
        const request = ++this._previewRequest;
        const ready = await this._pageFits();
        if (!ready || request !== this._previewRequest || !this._visible || this._shownPage !== 'main' ||
            this._shutdownPromise) return;
        logger.info('opening the full-screen page');
        return this._openPage(OVERVIEW_STATE);
    }

    async _openPreview() {
        if (!this._visible || this._shownPage !== 'main' || this._shutdownPromise) return;
        const request = ++this._previewRequest;
        // Explicit retry from the settings list. Never poll for a missing
        // renderer or automatically open a page over another activity.
        if (this._page.why) {
            this._pageUnfit = false;
            this._previewUnavailable = false;
            this._bounced = false;
        }
        const ready = this._pageUnfit ? false : await this._pageFits();
        if (request !== this._previewRequest || !this._visible || this._shutdownPromise) return;
        this._previewUnavailable = !ready;
        if (ready) return this._openPage(OVERVIEW_STATE);
        this._render();
    }

    _openPage(name) {
        this._previewRequest++;
        return Promise.resolve().then(() => this.rhmiApplication.openState(name))
            .catch((err) => logger.warn(`openState ${name} failed: ${err && err.message}`));
    }

    /* ---- visibility ---- */
    /* One page shown or hidden. The logs socket follows the Logs page; the
     * app counts as hidden once neither page has shown for HIDE_SETTLE_MS. */
    _pageVisible(page, visible) {
        if (this._shutdownPromise) {
            return;
        }
        if ((page === 'main' && !visible) || (page !== 'main' && visible)) this._previewRequest++;
        if ((page === 'logs' && !visible) || (visible && page !== 'logs')) this._comparison.stop();
        this._pages[page] = visible;
        if (visible) {
            this._shownPage = page;
        }
        if (visible && page !== 'overview' && this._handoff) {
            this._handoff = false;
            this._control.resumeMaps();
        }
        if (page === 'overview') {
            if (visible) this._showPage();
            else this._page.hide();
        } else if (visible) {
            this._pages.overview = false;
            this._page.hide();
        }
        if (page === 'logs') {
            if (visible) {
                this._comparison.probe();
                this._logs.open();
                this._renderLogs();
            } else {
                this._logs.close();
            }
        }
        clearTimeout(this._hideTimer);
        this._hideTimer = null;
        if (visible) {
            const wasVisible = this._visible;
            this._sawForeground = true;
            this._setVisible(true);
            if (this._control.connectedPatch() && !this._profiles.loading() && (page === 'main' || !wasVisible)) {
                this._profiles.load();
            }
        } else if (!this._pages.main && !this._pages.logs && !this._pages.overview) {
            this._hideTimer = setTimeout(() => {
                this._hideTimer = null;
                this._setVisible(false);
            }, HIDE_SETTLE_MS);
        }
    }

    _setVisible(visible) {
        if (!visible) {
            this._visit++;
            this._previewRequest++;
            this._pages = { main: false, logs: false, overview: false };
            this._comparison.stop();
            this._logs.close();
            this._page.close();
            this._pageUnfit = false;
            this._bounced = false;
            this._pageAsked = {};
            this._pageWish = null;
            clearTimeout(this._pageAskedTimer);
            clearTimeout(this._panelTimer);
            this._hadPanel = false;
            this._handoff = false;
        }
        if (this._shutdownPromise || this._visible === visible) {
            return;
        }
        this._visible = visible;
        logger.info(`page ${visible ? 'visible' : 'hidden'}`);
        this._reportVisibilityStatus(visible);
        if (visible) {
            this._control.open();
            /* back from an overlay or another app on the Logs page, which
             * says nothing of its own */
            if (this._shownPage === 'logs') {
                this._pages.logs = true;
                this._comparison.probe();
                this._logs.open();
                this._renderLogs();
            }
        } else {
            this._control.close();
        }
    }

    _reportVisibilityStatus(visible) {
        if (!this._initialized || !this._appStatusService) {
            return;
        }
        const reports = visible ?
            [this.registerActive(), this.registerHmiVisible()] :
            [this.unregisterHmiVisible(), this.registerInactive()];
        reports.forEach((report) => Promise.resolve(report).catch((err) =>
            logger.warn(`app status report failed: ${err && err.message}`)));
    }

    /* ---- rendering ---- */
    /* Writes text into a component's row unless it already shows it. */
    _write(name, text) {
        if (this._written[name] !== text) {
            this._written[name] = text;
            Promise.resolve(this._components[name].setValue(0, 'Text', text, 'Text'))
                .catch((err) => logger.warn(`${name} render failed: ${err && err.message}`));
        }
    }

    /* Writes a cell unless it already holds that value: a cell of the
     * component's (row null) or of its row. The slider's value goes through
     * the slider's own setStepValue, which keeps its step in step with it. */
    _writeCell(name, cell, value, type, row) {
        const key = `cell:${name}:${row == null ? '' : `${row}:`}${cell}`;
        if (this._written[key] !== value) {
            this._written[key] = value;
            const comp = this._components[name];
            Promise.resolve(cell === 'Value' && comp.setStepValue ? comp.setStepValue(value)
                : row == null ? comp.setValue(cell, value, type) : comp.setValue(row, cell, value, type))
                .catch((err) => logger.warn(`${name} ${cell} failed: ${err && err.message}`));
        }
    }

    /* Enables a component unless it already holds that state (the
     * drop-down and the slider have no setEnabled, only the property). */
    _setEnabled(name, enabled) {
        const key = `enabled:${name}`;
        if (this._written[key] !== enabled) {
            this._written[key] = enabled;
            const comp = this._components[name];
            Promise.resolve(comp.setEnabled ? comp.setEnabled(enabled) : comp.setProperty('Enabled', enabled ? 1 : 0, 'UInt'))
                .catch((err) => logger.warn(`${name} enable failed: ${err && err.message}`));
        }
    }

    /* Shows or hides a component unless it already holds that state. */
    _setVisibleComp(name, visible) {
        const key = `visible:${name}`;
        if (this._written[key] !== visible) {
            this._written[key] = visible;
            const comp = this._components[name];
            Promise.resolve(comp.setVisible ? comp.setVisible(visible) : comp.setProperty('Visible', visible ? 1 : 0, 'UInt'))
                .catch((err) => logger.warn(`${name} visibility failed: ${err && err.message}`));
        }
    }

    /* Ticks or unticks a checkbox unless it already holds that state. */
    _setSelected(name, selected) {
        const key = `selected:${name}`;
        if (this._written[key] !== selected) {
            this._written[key] = selected;
            Promise.resolve(this._components[name].setValue(0, 'eParam_RowSelected', selected, 'Bool'))
                .catch((err) => logger.warn(`${name} select failed: ${err && err.message}`));
        }
    }

    /* ---- the full-screen page (src/mgu_page.js) ---- */
    /* A choice the page made that the service confirms in its status: shown at once, until the
     * status says the same or PAGE_ASKED_MS passed. */
    _pageAsk(field, value) {
        this._pageAsked[field] = { value, sentFrom: this._control.renderStatus, until: Date.now() + PAGE_ASKED_MS };
        clearTimeout(this._pageAskedTimer);
        this._pageAskedTimer = setTimeout(() => this._renderPage(), PAGE_ASKED_MS + 50);
        if (this._pageAskedTimer.unref) this._pageAskedTimer.unref();
    }

    _pageSaid(field, value) {
        const asked = this._pageAsked[field];
        if (!asked) return value;
        // A quick A -> B -> A can match the old A still on screen. Only
        // a subsequent status can acknowledge the new request.
        if ((asked.sentFrom !== this._control.renderStatus && asked.value === value) || Date.now() > asked.until) {
            delete this._pageAsked[field];
            return value;
        }
        return asked.value;
    }

    // While Off the service has no cluster feed to report panel support.
    // Wait for its first connected status. Never carry a request into a host.
    _pagePanel() {
        const wish = this._pageWish, c = this._control, rs = c.renderStatus;
        if (!wish) return;
        if (!rs || rs.hosted || rs.map_held || c.clusterOn() === false || Date.now() >= wish.until) {
            this._pageWish = null;
        } else if (rs.cluster === 1 && Number.isInteger(rs.upper_panel)) {
            if (!wish.sent && c.canChooseShownOn()) {
                if (wish.reverse || rs.upper_panel !== wish.panel || (wish.panel && rs.upper_unavailable)) {
                    wish.sent = rs;
                    c.setMapStyle('upper_panel', wish.panel, wish.reverse);
                } else this._pageWish = null;
            } else if (wish.sent && wish.sent !== rs && rs.upper_panel === wish.panel) {
                this._pageWish = null;
            }
        }
        if (!this._pageWish) clearTimeout(this._panelTimer);
    }

    _pageAction(name, value) {
        const c = this._control, rs = c.renderStatus || {};
        logger.info(`PAGE ACTION ${name}${value === undefined ? '' : ' ' + value}`);
        const style = (key, field, v) => {
            if (v === undefined || v === this._pageSaid(field, rs[field])) return;
            this._pageAsk(field, v);
            c.setMapStyle(key, v);
        };
        try {
            if (name === 'handoff') {
                // Beem-Net already has the renderer client and Park checks.
                // Release only our control connection. No frame forwarding,
                // map hold, auto-start or background task in Maps.
                if (!this._handoff && this._pageModel().canHandoff) {
                    this._handoff = c.releaseForMedia();
                }
            } else if (name === 'resume') {
                if (this._handoff) {
                    this._handoff = false;
                    c.resumeMaps();
                }
            } else if (this._handoff) {
                return;
            } else if (name === 'source' && c.canChooseShownOn()) {
                const hud = c.hudOn() === true;
                if (value === 'fit') {
                    if (rs.hosted && !rs.map_held && !c.hiddenByStyle() && c.canResetMapView()) c.resetMapView();
                } else if (value === 'off') {
                    clearTimeout(this._panelTimer);
                    this._pageWish = null;
                    c.showOn(hud ? 'hud' : 'off');
                } else if (value === 'map' || value === 'full') {
                    if (!rs.hosted && !rs.map_held && (Number.isInteger(rs.upper_panel) || rs.cluster === 0)) {
                        const panel = value === 'full' ? 1 : 0, old = this._pageWish;
                        const reverse = !!(old && old.sent && old.panel !== panel);
                        this._pageWish = { panel, reverse, until: Date.now() + 6000, sent: null };
                        clearTimeout(this._panelTimer);
                        this._panelTimer = setTimeout(() => this._renderPage(), 6050);
                        this._panelTimer.unref();
                    }
                    if (c.clusterOn() !== true) c.showOn(hud ? 'both' : 'cluster');
                    this._pagePanel();
                }
            } else if (name === 'hud' && c.canChooseShownOn()) {
                const cluster = c.clusterOn() === true, hud = c.hudOn() !== true;
                c.showOn(cluster && hud ? 'both' : cluster ? 'cluster' : hud ? 'hud' : 'off');
            } else if (name === 'zoom') {
                c.zoomMap(10 * value);
            } else if (name === 'size') {
                c.setClusterSizeStep(c.clusterPlacement().step + value);
            } else if (name === 'moveMap') {
                c.moveMap(value);
            } else if (name === 'preset') {
                c.preset(value);
            } else if (name === 'position') {
                c.setClusterPosition(value);
            } else if (name === 'shape') {
                style('shape', 'map_shape', value);
            } else if (name === 'feather') {
                style('feather', 'map_feather', FEATHERS[FEATHERS.indexOf(this._pageSaid('map_feather', rs.map_feather)) + value]);
            } else if (name === 'reset') {
                c.resetMapView();
            } else if (name === 'card') {
                const current = this._pageSaid('turn_card', c.turnCard());
                if (rs.host_allows_card !== 0 && c.canSetTurnCard() && value !== current) {
                    this._pageAsk('turn_card', value);
                    c.setTurnCard(value, current);
                }
            } else if (name === 'cardSize') {
                style('scale', 'card_scale', CARD_SCALES[CARD_SCALES.indexOf(this._pageSaid('card_scale', rs.card_scale)) + value]);
            } else if (name === 'cardAlign') {
                style('align', 'card_align', value);
            } else if (name === 'example') {
                c.showTurnCardExample();
            } else if (name === 'patch') {
                if (value === 'aa' ? c.canEnableAa() : c.canEnable()) value === 'aa' ? c.enableAa() : c.enableMap();
            } else if (name === 'unpatch') {
                if (value === 'aa' ? c.canDisableAa() : c.canDisable()) value === 'aa' ? c.disableAa() : c.disableMap();
            } else if (name === 'phoneSize') {
                c.setPhoneSize(value);
            } else if (name === 'own') {
                if (this._profiles.canChooseOwn()) {
                    delete this._written[`selected:${PROFILE_NAME}`];
                    this._profiles.setOwn(!this._profiles.own);
                    this._render();
                }
            } else if (name === 'restart') {
                if (c.canRestart()) c.requestRestart();
            } else if (name === 'guide') {
                const hide = c.hideGuidance();
                if (hide !== null && !c.guidanceUnavailable()) {
                    const current = this._pageSaid('hide_bmw_guidance', hide ? 1 : 0);
                    this._pageAsk('hide_bmw_guidance', current ? 0 : 1);
                    c.toggleGuidance(current === 1);
                }
            }
        } catch (err) {
            logger.warn(`page ${name} failed: ${err && err.message}`);
        }
        this._renderPage();
    }

    /* What the page shows: the same state and the same "can this be changed now" as the list's rows. */
    _secondInstall() {
        // The Store suffixes the second copy when both launcher entries exist.
        return /^robertn_waze_cluster[0-9]+$/.test((this._packageJson || {}).name || this.getAppId());
    }

    _pageModel() {
        const c = this._control, rs = c.renderStatus || {};
        const clusterOn = c.clusterOn(), hudOn = c.hudOn(), canChoose = c.canChooseShownOn();
        const hosted = !!rs.hosted, held = !!rs.map_held, on = clusterOn === true;
        if (rs.cluster === 1 && !held && rs.state !== 'starting') this._hadPanel = Number.isInteger(rs.upper_panel);
        const panelKnown = Number.isInteger(rs.upper_panel) || (!on && this._hadPanel);
        const failed = !hosted && rs.upper_unavailable === 1;
        // A saved preference alone says nothing about the actual destination.
        const panel = !hosted && !failed && rs.upper_panel === 1 && rs.target === 'panel' ? 1 : 0;
        const source = clusterOn === null ? null : !on ? 'off' : held ? 'video' : panel === 1 ? 'full' : 'map';
        const state = (c.render.incompatible || c.patch.incompatible) ? 'Update needed' : rs.state === 'unsupported' ? 'Unavailable'
            : clusterOn === null ? 'Connecting…' : !on ? 'Off' : c.render.link !== 'up' ? 'Unavailable'
            : held ? 'Paused for media' : c.hiddenByStyle() ? 'Hidden by style'
            : this._pageWish ? 'Starting…' : rs.state === 'showing' ? 'Showing' : rs.state === 'starting' ? 'Starting…' : rs.state === 'frozen' ? 'Frozen'
            : rs.state === 'error' ? 'Unavailable' : 'Waiting for the phone';
        const light = state === 'Showing' ? 'ok' : state === 'Frozen' || state === 'Unavailable' || state === 'Update needed' ? 'warn' : 'idle';

        const zoom = c.mapZoom(), layout = c.clusterLayout();
        const limited = !!rs.cluster_layout_limited;
        const adjustable = on && layout !== null && c.customClusterLayout(), canLayout = c.canSetClusterLayout();
        const placement = c.clusterPlacement();
        const sizeNote = !on ? null : limited ? 'Compact layout unavailable'
            : adjustable ? null : hosted ? 'Set by cluster style' : clusterOn === null ? null : 'Unavailable';
        const shape = on && Number.isInteger(rs.map_shape) ? this._pageSaid('map_shape', rs.map_shape) : null;
        const featherValue = on && FEATHERS.indexOf(rs.map_feather) >= 0 ? this._pageSaid('map_feather', rs.map_feather) : null;
        const [dx, dy] = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]][limited ? 0 : placement.position];
        const size = limited || layout === null ? 100 : 50 + 5 * placement.step;

        const cardAllowed = rs.host_allows_card !== 0;
        const mode = c.turnCard() === null ? null : cardAllowed ? this._pageSaid('turn_card', c.turnCard()) : 'off';
        const adjust = cardAllowed && c.canShowTurnCardExample();
        const scale = CARD_SCALES.indexOf(rs.card_scale) >= 0 ? this._pageSaid('card_scale', rs.card_scale) : null;
        const align = [0, 1, 2].indexOf(rs.card_align) >= 0 ? this._pageSaid('card_align', rs.card_align) : null;
        const hide = c.hideGuidance(), guideOff = c.guidanceUnavailable();
        const hint = c.turnCardHint();
        /* a patch's state as the list says it, by the word's English (the page's atlas is keyed by it) */
        const states = PATCH_STATES();
        const patchRow = (text, patch, remove) => {
            const said = states.find((pair) => pair[0] === text);
            const key = said ? said[1] : 'Unavailable';
            return { state: key, patch, remove,
                light: key === 'Patched' ? 'ok' : /^(Failed|Update needed|Partly patched|Changed by another tool)/.test(key || '') ? 'warn' : 'idle' };
        };
        const profiles = this._profiles;
        const general = {
            carplay: patchRow(c._carplayState(), c.canEnable(), c.canDisable()),
            phoneSize: c.phoneSize(),
            aa: patchRow(c._aaState(), c.canEnableAa(), c.canDisableAa()),
            own: { on: !!profiles.ownShown(), can: profiles.canChooseOwn(),
                note: c.ownSettings === true && profiles.unreadable() ? "Driver profile can't be read" : null },
            restart: c.restartNeeded() || c.restartRequested() ? { can: c.canRestart() } : null
        };
        return {
            general,
            handoff: !!this._handoff,
            canHandoff: !this._handoff && !this._pageWish && on && c.canReleaseForMedia(),
            alternate: this._secondInstall(),
            state, light, canChoose, source, hosted, video: held && on,
            full: hosted ? 'style' : !panelKnown ? null : failed ? 'failed' : 'ok',
            fitted: hosted && on && !held && !c.hiddenByStyle() && layout === 0 && zoom === 100,
            canFit: hosted && !held && !c.hiddenByStyle() && c.canResetMapView(),
            pendingSource: this._pageWish ? (this._pageWish.panel ? 'full' : 'map') : null,
            hud: hudOn === null ? null : { on: hudOn, can: canChoose, note: hudOn && c.hudDisabled() ? 'Disabled after errors' : null },
            map: {
                zoom: { v: on ? zoom : null, can: c.canSetMapZoom() },
                size: { v: adjustable ? size : null, can: adjustable && canLayout }, note: sizeNote,
                feather: { i: featherValue === null ? null : FEATHERS.indexOf(featherValue), v: featherValue, can: featherValue !== null },
                shape: { i: shape, can: shape !== null },
                fine: c.finePosition(),
                position: { i: adjustable ? (limited ? 0 : placement.x != null ? null : placement.position) : null, can: adjustable && canLayout && layout !== 0 },
                positionNote: adjustable && canLayout && layout === 0 ? 'Reduce size to move' : null,
                reset: c.canResetMapView()
            },
            card: { mode, can: cardAllowed && c.canSetTurnCard(), adjust,
                size: { i: scale === null ? null : CARD_SCALES.indexOf(scale), v: scale }, align,
                example: adjust,
                note: !cardAllowed ? 'Set by cluster style'
                    : hint ? 'Instrument cluster › Central display area: Map view or Route preview' : null },
            guide: hide === null ? null : { on: this._pageSaid('hide_bmw_guidance', hide ? 1 : 0) === 1 && !guideOff, can: !guideOff && clusterOn !== false },
            sketch: {
                mode: !on ? 'off' : held ? 'video' : c.hiddenByStyle() ? 'hidden' : panel === 1 ? 'full' : 'map',
                zoom: zoom || 100, size, hosted,
                dx: limited || placement.x == null ? dx : placement.x / 5 - 2,
                dy: limited || placement.y == null ? dy : placement.y / 5 - 2,
                window: panel === 1 && rs.target === 'panel' ? c.mapWindow() : null,
                shape: shape || 0, feather: featherValue || 0,
                card: mode, cardScale: scale || 100, align: align === null ? 1 : align,
                windowWidth: (rs.map_window && rs.map_window.w) || 0
            }
        };
    }

    _renderPage() {
        if (!this._page.ready || this._shutdownPromise) return;
        this._pagePanel();
        const model = this._pageModel();
        if (this._pages.overview) this._page.show(model);
        else this._page.update(model);
    }

    _renderOverviewLink() {
        const why = this._pageUnfit && this._page.why;
        this._write(OVERVIEW, why ? 'Retry page · ' + why : t('Layout preview'));
        this._setVisibleComp(OVERVIEW, !!why || (!this._previewUnavailable && !this._pageUnfit));
    }

    _render() {
        if (!this._state || this._shutdownPromise) {
            return;
        }
        const c = this._control;
        this._renderOverviewLink();
        this._renderPage();
        /* the page's host state has four buttons of its own under the page: named and kept working */
        [[OV_DOWN, t('Zoom out')], [OV_UP, t('Zoom in')],
            [OV_SETTINGS, t('Map controls')], [OV_LOGS, t('Logs')]].forEach(([name, label]) => this._write(name, label));
        this._setEnabled(OV_DOWN, c.canSetMapZoom() && c.mapZoom() > 100);
        this._setEnabled(OV_UP, c.canSetMapZoom() && c.mapZoom() < 160);
        [[ENABLE_NAME, t('Patch')], [DISABLE_NAME, t('Remove patch')], [AA_ENABLE_NAME, t('Patch')], [AA_DISABLE_NAME, t('Remove patch')],
            [AA_ZOOM_OUT_NAME, t('Zoom out')], [AA_ZOOM_IN_NAME, t('Zoom in')],
            [HEAD_GENERAL_NAME, t('General')], [LOGS_NAME, t('Logs')],
            [RESTART_NAME, t('Restart head unit')]].forEach(([name, text]) => this._write(name, text));
        this._write(STATUS_NAME, c.statusText());
        this._write(MAP_NAME, c.mapText(true));
        this._write(AA_STATUS_NAME, c.aaStatusText());
        this._write(AA_ZOOM_NAME, c.zoomText());
        this._write(AA_CARD_NAME, c.cardText());
        this._setSelected(AA_CARD_NAME, c.cardHidden());
        this._write(CAPTURE_NAME, c.captureButtonText());
        this._write(CAPTURE_STATUS, c.captureText());
        [[ENABLE_NAME, c.canEnable()], [DISABLE_NAME, c.canDisable()],
            [AA_ENABLE_NAME, c.canEnableAa()], [AA_DISABLE_NAME, c.canDisableAa()],
            [AA_ZOOM_OUT_NAME, c.canZoom(-ZOOM_STEP)], [AA_ZOOM_IN_NAME, c.canZoom(ZOOM_STEP)],
            [AA_CARD_NAME, c.canToggleCard()], [CAPTURE_NAME, c.canCapture()], [RESTART_NAME, c.canRestart()]]
            .forEach(([name, enabled]) => this._setEnabled(name, enabled));
        const restartText = c.restartText();
        this._setVisibleComp(RESTART_NAME, c.restartNeeded() || c.restartRequested());
        this._write(RESTART_STATUS_NAME, restartText);
        this._setVisibleComp(RESTART_STATUS_NAME, restartText !== '');
        const wifi = c.wifiText(), hint = c.wifiHint();
        this._write(WIFI_NAME, wifi);
        this._setVisibleComp(WIFI_NAME, wifi !== '');
        this._write(WIFI_HINT_NAME, hint);
        this._setVisibleComp(WIFI_HINT_NAME, hint !== '');
        const hide = c.hideGuidance();
        const unavailable = c.guidanceUnavailable();
        /* where the map shows: the choice, '—' in its place until the render has said */
        const shownOn = SHOWN_ON.indexOf(c.shownOn());
        this._writeCell(SHOW_ON_NAME, 'HeaderText', t('Show on'), 'Text');
        [t('Cluster'), t('HUD (experimental)'), t('Cluster and HUD (experimental)'), t('Off')].forEach((text, row) =>
            this._writeCell(SHOW_ON_NAME, 'ItemText', row === 0 && shownOn < 0 ? '—' : text, 'Text', row));
        this._writeCell(SHOW_ON_NAME, 'SelectedItem', Math.max(shownOn, 0), 'UInt');
        this._setEnabled(SHOW_ON_NAME, c.canChooseShownOn());
        const clusterOn = c.clusterOn();
        const zoom = c.mapZoom();
        const rs = c.renderStatus || {};
        const sectionsAvailable = clusterOn === true && Number.isInteger(rs.map_shape);
        this._setVisibleComp(MAP_OPTIONS, sectionsAvailable);
        const section = sectionsAvailable ? this._mapSection : 'all';
        if (sectionsAvailable) {
            this._writeCell(MAP_OPTIONS, 'HeaderText', t('Map controls'), 'Text');
            [t('All options'), t('Map shape'), t('Size and position'), t('Map zoom')].forEach((word, i) =>
                this._writeCell(MAP_OPTIONS, 'ItemText', word, 'Text', i));
            this._writeCell(MAP_OPTIONS, 'SelectedItem', MAP_SECTIONS.indexOf(section), 'UInt');
        }
        const showZoom = zoom !== null && clusterOn === true && (section === 'all' || section === 'zoom');
        this._setVisibleComp(MAP_ZOOM, showZoom);
        this._setVisibleComp(OUT, showZoom);
        this._setVisibleComp(IN, showZoom);
        if (showZoom) {
            this._write(OUT, t('Zoom out') + '  −' + (zoom === 100 ? '   ·   100 %' : ''));
            this._write(IN, t('Zoom in') + '  +');
            this._setEnabled(OUT, c.canSetMapZoom() && zoom > 100);
            this._setEnabled(IN, c.canSetMapZoom() && zoom < 160);
        }
        const standalone = clusterOn === true && Number.isInteger(rs.upper_panel) &&
            (section === 'all' || section === 'placement');
        this._setVisibleComp(STANDALONE, standalone);
        if (standalone) {
            this._writeCell(STANDALONE, 'HeaderText', t('Standalone map'), 'Text');
            this._writeCell(STANDALONE, 'ItemText', t('Standard'), 'Text', 0);
            this._writeCell(STANDALONE, 'ItemText', t('Upper panel (covers gauges)'), 'Text', 1);
            this._writeCell(STANDALONE, 'SelectedItem', rs.upper_panel, 'UInt');
            this._setEnabled(STANDALONE, !rs.hosted && c.canChooseShownOn());
        }
        STYLE_CHOICES.forEach(([name, key, field, options]) => {
            const row = options.indexOf(rs[field]);
            const outline = key === 'feather' || key === 'shape';
            const show = clusterOn === true && row >= 0 && (!outline || section === 'all' || section === 'appearance');
            this._setVisibleComp(name, show);
            if (!show) return;
            const edge = key === 'feather', align = key === 'align';
            const title = key === 'shape' ? t('Map shape') : edge ? t('Soft edges') : t('Turn card: {0}', align ? t('Position') :
                t('Size: {0}', '').replace(/[:：]\s*$/, '').trim());
            this._writeCell(name, 'HeaderText', title, 'Text');
            const shapes = key === 'shape' ? [t('Standard'), t('Square'), t('Rounded'), t('Capsule')] : null;
            options.forEach((v, i) => this._writeCell(name, 'ItemText', shapes ? shapes[i] : edge ?
                (v ? v + ' px' : t('Standard')) : align ? [t('Move left'), t('Centre'), t('Move right')][i] :
                t('{0} %', v), 'Text', i));
            this._writeCell(name, 'SelectedItem', row, 'UInt');
            this._setEnabled(name, outline || (rs.host_allows_card !== 0 && c.canShowTurnCardExample()));
        });
        if (showZoom) {
            this._writeCell(MAP_ZOOM, 'HeaderText', t('Zoom: {0}', '').replace(/[:：]\s*$/, '').trim(), 'Text');
            for (let row = 0; row < 7; row++) this._writeCell(MAP_ZOOM, 'ItemText', t('{0} %', 100 + row * 10), 'Text', row);
            this._writeCell(MAP_ZOOM, 'SelectedItem', Math.round((zoom - 100) / 10), 'UInt');
            this._setEnabled(MAP_ZOOM, c.canSetMapZoom());
        }
        const clusterLayout = c.clusterLayout();
        const { hosted, cluster_layout_limited: limited } = c.renderStatus || {};
        this._write(HEAD_DISPLAY_NAME, hosted && clusterOn ? t('Map display') + ' · ' + t('Style window') : t('Map display'));
        this._write(RESET_VIEW, t('Reset map view'));
        this._setVisibleComp(RESET_VIEW, clusterOn === true && (clusterLayout !== null || showZoom));
        this._setEnabled(RESET_VIEW, c.canResetMapView());
        const showLayout = clusterOn === true && clusterLayout !== null && (section === 'all' || section === 'placement');
        const adjustable = showLayout && c.customClusterLayout();
        const canLayout = c.canSetClusterLayout();
        let layoutMessage = '';
        if (adjustable) {
            const { step, position } = c.clusterPlacement();
            if (section === 'placement') {
                this._writeCell(SIZE_LIST, 'HeaderText', t('Size: {0}', '').replace(/[:：]\s*$/, '').trim(), 'Text');
                for (let i = 0; i <= 10; ++i)
                    this._writeCell(SIZE_LIST, 'ItemText', t('{0} %', 50 + 5 * i), 'Text', i);
                this._writeCell(SIZE_LIST, 'SelectedItem', step, 'UInt');
            }
            this._writeCell(CLUSTER_SIZE_NAME, 'TextDescription', c.clusterSizeText(), 'Text', 0);
            this._writeCell(CLUSTER_SIZE_NAME, 'Value', step, 'SInt', 0);
            this._writeCell(CLUSTER_POSITION_NAME, 'HeaderText', t('Position'), 'Text');
            [clusterLayout === 0 ? t('Reduce size to move') : t('Centre'), t('Move left'), t('Move right'), t('Move up'), t('Move down'),
                t('{0}, {1}', t('Move left'), t('Move up')), t('{0}, {1}', t('Move right'), t('Move up')),
                t('{0}, {1}', t('Move left'), t('Move down')), t('{0}, {1}', t('Move right'), t('Move down'))]
                .forEach((word, row) => this._writeCell(CLUSTER_POSITION_NAME, 'ItemText', word, 'Text', row));
            this._writeCell(CLUSTER_POSITION_NAME, 'SelectedItem', position, 'UInt');
            this._setEnabled(CLUSTER_POSITION_NAME, canLayout && clusterLayout !== 0);
            if (limited) layoutMessage = t('Compact layout unavailable');
        } else if (showLayout) {
            this._writeCell(CLUSTER_LAYOUT_NAME, 'HeaderText', t('Cluster map layout'), 'Text');
            const pct = t('{0} %', 85);
            [t('Standard'), ...[t('Centre'), t('Move left'), t('Move right'), t('Move up'), t('Move down')].map((word) => `${pct} · ${word}`)]
                .forEach((word, row) => this._writeCell(CLUSTER_LAYOUT_NAME, 'ItemText', word, 'Text', row));
            this._writeCell(CLUSTER_LAYOUT_NAME, 'SelectedItem', limited ? 0 : clusterLayout, 'UInt');
            if (limited) {
                layoutMessage = t('Compact layout unavailable');
            }
        } else if (section === 'all' || section === 'placement') {
            const reason = clusterOn === false ? t('Off') : hosted ? t('Set by cluster style')
                : clusterOn === null ? t('Connecting…') : t('Unavailable');
            layoutMessage = oneRow(`${t('Cluster map layout')}: ${reason}`);
        }
        this._setEnabled(CLUSTER_LAYOUT_NAME, canLayout && !adjustable);
        this._setEnabled(CLUSTER_SIZE_NAME, adjustable && canLayout);
        this._write(CLUSTER_LAYOUT_STATUS_NAME, layoutMessage);
        this._setVisibleComp(CLUSTER_LAYOUT_NAME, showLayout && !adjustable);
        this._setVisibleComp(CLUSTER_SIZE_NAME, adjustable && section !== 'placement');
        this._setVisibleComp(SIZE_LIST, adjustable && section === 'placement');
        this._setEnabled(SIZE_LIST, adjustable && canLayout && section === 'placement');
        this._setVisibleComp(CLUSTER_POSITION_NAME, adjustable);
        this._setVisibleComp(CLUSTER_LAYOUT_STATUS_NAME, layoutMessage !== '');
        const profiles = this._profiles;
        this._write(PROFILE_NAME, t('Own settings for this driver'));
        this._setSelected(PROFILE_NAME, profiles.ownShown());
        this._setEnabled(PROFILE_NAME, profiles.canChooseOwn());
        const unreadable = c.ownSettings === true && profiles.unreadable();
        const notice = unreadable ? t("Driver profile can't be read") : (c.render.incompatible || c.patch.incompatible)
            ? t('Update needed') : this._secondInstall() ? 'Close the original Maps on cluster. Use MGU Maps only.' : '';
        this._write(PROFILE_STATUS_NAME, notice);
        this._setVisibleComp(PROFILE_STATUS_NAME, !!notice);
        /* the turn box's hold follows the map on the cluster */
        this._setEnabled(GUIDE_NAME, hide !== null && !unavailable && c.clusterOn() !== false);
        this._write(GUIDE_NAME, t("Hide BMW's turn box"));
        this._setSelected(GUIDE_NAME, !!hide && !unavailable);
        this._write(TURN_CARD_NAME, c.turnCardText());
        this._setEnabled(TURN_CARD_NAME, c.canSetTurnCard());
        this._write(TURN_CARD_SHOW_NAME, t('Show an example'));
        this._setEnabled(TURN_CARD_SHOW_NAME, rs.host_allows_card !== 0 && c.canShowTurnCardExample());
        const cardHint = rs.host_allows_card === 0 ? t('Set by cluster style') : c.turnCardHint();
        this._write(TURN_CARD_HINT_NAME, cardHint);
        this._setVisibleComp(TURN_CARD_HINT_NAME, cardHint !== '');
        const showHud = c.hudOn() === true;
        [HEAD_HUD_NAME, HUD_NAME, HUD_KEEP_NAME, HUD_SIZE_NAME, HUD_POS_NAME, HUD_CENTRE_NAME, ...Object.values(HUD_MOVE_NAMES)]
            .forEach((n) => this._setVisibleComp(n, showHud));
        if (!showHud) {
            [HUD_KEEP_NAME, HUD_SIZE_NAME, HUD_CENTRE_NAME, ...Object.values(HUD_MOVE_NAMES)]
                .forEach((n) => this._setEnabled(n, false));
            return;
        }
        [[HEAD_HUD_NAME, t('HUD')], [HUD_MOVE_NAMES.left, t('Move left')], [HUD_MOVE_NAMES.right, t('Move right')],
            [HUD_MOVE_NAMES.up, t('Move up')], [HUD_MOVE_NAMES.down, t('Move down')], [HUD_CENTRE_NAME, t('Centre')]]
            .forEach(([name, value]) => this._write(name, value));
        this._write(HUD_NAME, c.hudText());
        this._write(HUD_KEEP_NAME, t("Keep HUD map over BMW's pop-ups"));
        this._setSelected(HUD_KEEP_NAME, c.hudKeepShown() === true);
        this._setEnabled(HUD_KEEP_NAME, c.canKeepHud());
        /* the size slider and the place buttons: greyed while the HUD is off
         * or disabled (the HMI greys no label) */
        const adjust = c.canChangeHudSize();
        this._writeCell(HUD_SIZE_NAME, 'TextDescription', c.hudSizeText(), 'Text', 0);
        if (c.hudSizeStep() !== null) {
            this._writeCell(HUD_SIZE_NAME, 'Value', c.hudSizeStep(), 'SInt', 0);
        }
        this._setEnabled(HUD_SIZE_NAME, adjust);
        this._write(HUD_POS_NAME, c.hudPositionText());
        Object.values(HUD_MOVE_NAMES).forEach((n) => this._setEnabled(n, adjust));
        this._setEnabled(HUD_CENTRE_NAME, c.canCentreHud());
    }

    _renderComparison() {
        if (!this._pages.logs || !this._logsState || this._shutdownPromise) return;
        const test = this._comparison;
        this._setVisibleComp(COMPARE, test.available);
        this._setVisibleComp(COMPARISON_RESULT, test.available);
        if (!test.available) {
            if (test.mode) test.stop();
            return;
        }
        const at = placement(this._control);
        if (test.mode && at !== test.at) test.stop();
        this._writeCell(COMPARE, 'HeaderText', t('Renderer comparison'), 'Text');
        const labels = [t('Off'), 'Faster-ida · ' + t('8 layers'), 'Scene Lab · ' + t('1 layer')];
        labels.forEach((label, i) => this._writeCell(COMPARE, 'ItemText', label, 'Text', i));
        this._writeCell(COMPARE, 'SelectedItem', test.mode, 'UInt');
        this._setEnabled(COMPARE, !!at);
        let status;
        if (!at) status = t('Show a standalone cluster map to compare');
        else {
            const timing = mode => {
                const r = test.results[mode];
                if (r) return r.failed ? t('Unavailable') : r.ms + ' ms';
                return test.mode === mode ? t('Starting…') : '—';
            };
            status = t('Renderer acknowledgement') + ' · Faster-ida ' + timing(1) + ' / Scene Lab ' + timing(2);
        }
        this._write(COMPARISON_RESULT, status);
    }

    _renderLogs() {
        if (!this._logsState || this._shutdownPromise) {
            return;
        }
        this._write(LOGS_SAVE, t('Save logs'));
        const reason = this._page.why || (this._page.status === 'touch' ? 'Touch only' : '');
        this._write(LOGS_STATUS, this._logs.statusText() + (reason ? ' · ' + reason : ''));
        this._write(LOGS_URL, this._logs.urlText());
        this._setEnabled(LOGS_SAVE, this._logs.canSave());
        const rows = this._logs.rows();
        LOGS_ROW_NAMES.forEach((name, i) => this._write(name, oneRow(rows[i])));
        if (this._pages.logs) {
            this._renderComparison();
            this._showQr(this._logs.url());
        }
    }

    /* Writes url's QR code (none: a blank square) as a new file and shows it,
     * then removes the one it replaced. */
    _showQr(url) {
        const rhmi = this.rhmiApplication;
        if (this._qr.url === url || !rhmi) {
            return this._qr.chain;
        }
        this._qr.url = url;
        const sequence = ++this._qr.sequence;
        this._qr.chain = this._qr.chain.then(async () => {
            if (this._shutdownPromise || sequence !== this._qr.sequence) {
                return;
            }
            /* The HMI reads the picture: the folder and the file world-readable. */
            const file = path.join(QR_DIR, 'qr_' + Date.now() + '_' + sequence + '.png');
            let bundle;
            try {
                try {
                    fs.mkdirSync(QR_DIR);
                } catch (e) {
                    if (e.code !== 'EEXIST') {
                        throw e;
                    }
                }
                fs.chmodSync(QR_DIR, 0o755);
                bundle = rhmi.getResourceBundle();
                fs.writeFileSync(file, getQrPng()(url).png);
                fs.chmodSync(file, 0o644);
                await bundle.createResourceHandles([file]);
                await this._components[LOGS_QR].setValue(0, 'Graphic', file, 'ResourceId');
                await rhmi.flush();
            } catch (err) {
                if (sequence === this._qr.sequence) {
                    this._qr.url = undefined;
                }
                await this._retireQr(bundle, file);
                logger.warn('QR code failed: ' + (err && err.message));
                return;
            }
            const old = this._qr.file;
            this._qr.file = file;
            if (old) {
                await this._retireQr(bundle, old);
            }
        });
        return this._qr.chain;
    }

    _retireQr(bundle, file) {
        return Promise.resolve()
            .then(() => bundle && bundle.destroyResourceHandles([file]))
            .catch((err) => logger.warn(`QR handle ${file}: ${err && err.message}`))
            .then(() => {
                try {
                    fs.unlinkSync(file);
                } catch (e) {
                    /* gone already */
                }
            });
    }

    _removeStaleQr() {
        try {
            fs.readdirSync(QR_DIR).filter((n) => /^qr_\d+(?:_\d+)?\.png$/.test(n))
                .forEach((n) => fs.unlinkSync(path.join(QR_DIR, n)));
        } catch (e) {
            /* no folder yet */
        }
    }

    /* ---- shutdown ---- */
    _handleShutdown(reason) {
        if (this._shutdownPromise) {
            return this._shutdownPromise;
        }
        logger.info(`robertn_waze_cluster shutdown: ${JSON.stringify(reason)}`);
        clearTimeout(this._hideTimer);
        this._comparison.stop();
        this._control.close();
        this._logs.close();
        this._pages.overview = false;
        this._page.close();
        clearTimeout(this._pageAskedTimer);
        clearTimeout(this._panelTimer);
        this._profiles.stop();
        this._shutdownPromise = this._qr.chain
            .then(() => {
                if (this._qr.file) {
                    return this._retireQr(null, this._qr.file);
                }
            })
            .then(() => this.destroyBundles().catch((err) =>
                logger.info(`destroyBundles: ${err && err.message}`)))
            .then(() => process.exit(0));
        return this._shutdownPromise;
    }
}

const app = new WazeClusterApp();
app.start().catch((err) => {
    /* Stays resident so the manager can stop or restart it. */
    logger.error(`robertn_waze_cluster failed to start: ${err && err.message}`);
});
