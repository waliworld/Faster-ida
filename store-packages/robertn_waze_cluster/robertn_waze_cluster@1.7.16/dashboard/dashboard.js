'use strict';

(function () {
    var controls = document.querySelectorAll('button[data-action]');
    var connection = document.getElementById('connection');
    var mapZoom = document.getElementById('map-zoom');
    var zoomLabel = document.getElementById('map-zoom-label');
    var standalone = document.getElementById('standalone');
    var shapeSelect = document.getElementById('map-shape');
    var edgeSelect = document.getElementById('map-feather');
    var hudSize = document.getElementById('hud-size');
    var mapPreview = document.getElementById('map-preview');
    var clusterSize = document.getElementById('cluster-size');
    var clusterOutput = document.getElementById('cluster-size-label');
    var positions = ['Centred', 'Left', 'Right', 'Higher', 'Lower', 'Upper left', 'Upper right', 'Lower left', 'Lower right'];
    var travelX = [2, 1, 3, 2, 2, 1, 3, 1, 3];
    var travelY = [2, 2, 2, 1, 3, 1, 1, 3, 3];
    var activePosition = 0;
    var lastState = '';
    var pending = [];
    var reading = false;
    var writing = false;
    var change = 0;

    function request(method, url, data, callback) {
        var xhr = new XMLHttpRequest();
        xhr.open(method, url);
        xhr.timeout = 3000;
        if (data) {
            xhr.setRequestHeader('Content-Type', 'application/json');
            xhr.setRequestHeader('X-Maps-Action', '1');
        }
        xhr.onloadend = function () {
            var status = null;
            try {
                status = JSON.parse(xhr.responseText);
            } catch (error) {
                status = null;
            }
            callback(xhr.status, status);
        };
        xhr.send(data && JSON.stringify(data));
    }

    function preview(step, position) {
        var size = 50 + step * 5;
        var travel = 100 - size;
        mapPreview.style.width = size + '%';
        mapPreview.style.height = size + '%';
        mapPreview.style.left = travel * travelX[position] / 4 + '%';
        mapPreview.style.top = travel * travelY[position] / 4 + '%';
        document.getElementById('layout-name').textContent = size === 100 ? 'Standard' : size + '% · ' + positions[position];
        clusterOutput.textContent = size + '%';
    }

    function render(state, message) {
        var display = state.display;
        var label = state.ready ? (state.preview ? 'Simulator' : 'Connected') : 'Connecting';
        connection.textContent = message || label;
        connection.parentNode.classList.toggle('ready', state.ready && !message);
        document.getElementById('placement').textContent = state.hosted ? 'Inside cluster style' : '';
        mapZoom.disabled = !state.canZoom;
        mapZoom.value = state.zoom === null ? 100 : state.zoom;
        zoomLabel.textContent = state.zoom === null ? '—' : state.zoom + '%';
        standalone.disabled = !state.canStyle || !state.canDisplay || state.hosted || state.standalone == null;
        standalone.value = state.standalone || 0;
        shapeSelect.disabled = !state.canStyle || state.shape == null;
        edgeSelect.disabled = !state.canStyle || state.feather == null;
        shapeSelect.value = state.shape || 0;
        edgeSelect.value = state.feather || 0;
        activePosition = state.clusterPosition;
        var sizeEnabled = state.canLayout && state.customLayout;
        clusterSize.disabled = !sizeEnabled;
        if (document.activeElement !== clusterSize) {
            clusterSize.value = state.clusterStep;
        }
        preview(state.layoutLimited ? 10 : state.clusterStep, activePosition);
        if (state.panelWindow) {
            var box = state.panelWindow;
            mapPreview.style.left = (100 * box.x / 1920) + '%';
            mapPreview.style.top = (100 * box.y / 720) + '%';
            mapPreview.style.width = (100 * box.w / 1920) + '%';
            mapPreview.style.height = (100 * box.h / 720) + '%';
        }
        if (state.layoutLimited) clusterOutput.textContent = (50 + state.clusterStep * 5) + '%';
        document.getElementById('layout-status').textContent = state.layoutLimited ? 'Standard shown. Try another size.'
            : sizeEnabled ? 'Changes apply live'
            : display === 'hud' || display === 'off' ? 'Cluster map off'
            : state.hosted ? 'Hosted layout unavailable' : 'Waiting for map controls';
        mapPreview.hidden = display === 'off' || display === 'hud';
        var shortSide = mapPreview.clientHeight;
        var fade = Math.min(shortSide / 4, shortSide * (state.feather || 0) / (state.hosted ? 540 : 480));
        var radius = [2 * fade, 0, shortSide / 6, shortSide / 2][state.shape || 0];
        mapPreview.style.borderRadius = radius + 'px';
        mapPreview.style.boxShadow = fade ? 'inset 0 0 ' + fade + 'px ' + fade / 2 + 'px #101817' : '';
        document.getElementById('hud-settings').hidden = !state.hud;
        hudSize.disabled = !state.canHud;
        if (document.activeElement !== hudSize && state.hudStep !== null) {
            hudSize.value = state.hudStep;
        }
        document.getElementById('hud-size-label').textContent = state.hudSize;
        document.getElementById('hud-position').textContent = state.hudPosition;

        Array.prototype.forEach.call(controls, function (button) {
            var action = button.dataset.action;
            var value = button.dataset.value;
            if (action === 'display') {
                button.setAttribute('aria-pressed', display === value);
                button.disabled = !state.canDisplay;
            } else if (action === 'layout') {
                button.disabled = !state.canLayout || state.layout === 0;
            } else if (action === 'cluster-position') {
                button.setAttribute('aria-pressed', state.clusterPosition === Number(value));
                button.disabled = !sizeEnabled || state.clusterStep === 10;
            } else {
                button.disabled = !(action === 'hud-centre' ? state.canCentreHud : state.canHud);
            }
        });
    }

    function refresh() {
        if (reading || writing || document.hidden) {
            return;
        }
        var before = change;
        reading = true;
        request('GET', 'api/status', null, function (status, state) {
            reading = false;
            if (before !== change) {
                return;
            }
            if (status === 200 && state) {
                var next = JSON.stringify(state);
                if (next !== lastState) {
                    lastState = next;
                    render(state);
                }
                return;
            }
            lastState = '';
            connection.textContent = 'Disconnected';
            connection.parentNode.classList.remove('ready');
            Array.prototype.forEach.call(controls, function (button) { button.disabled = true; });
            mapZoom.disabled = true;
            standalone.disabled = !state.canStyle || !state.canDisplay || state.hosted || state.standalone == null;
        standalone.value = state.standalone || 0;
        shapeSelect.disabled = true;
            edgeSelect.disabled = true;
            hudSize.disabled = true;
            clusterSize.disabled = true;
        });
    }

    function set(action, value) {
        if (writing) {
            if (pending.length < 8) pending.push([action, value]);
            return;
        }
        writing = true;
        change += 1;
        request('POST', 'api/settings', { action: action, value: value }, function (status, state) {
            writing = false;
            lastState = '';
            if (state) {
                render(state, status === 409 ? 'Setting unavailable' : '');
            } else {
                refresh();
            }
            if (pending.length) {
                var next = pending.shift();
                set(next[0], next[1]);
            }
        });
    }

    Array.prototype.forEach.call(controls, function (button) {
        button.disabled = true;
        button.addEventListener('click', function () {
            var action = button.dataset.action;
            var value = button.dataset.value;
            set(action, action === 'layout' || action === 'cluster-position' ? Number(value) : value);
        });
    });
    clusterSize.disabled = true;
    mapZoom.addEventListener('input', function () { zoomLabel.textContent = mapZoom.value + '%'; });
    mapZoom.addEventListener('change', function () { set('map-zoom', Number(mapZoom.value)); });
    standalone.addEventListener('change', function () { set('standalone', Number(standalone.value)); });
    shapeSelect.addEventListener('change', function () { set('map-shape', Number(shapeSelect.value)); });
    edgeSelect.addEventListener('change', function () { set('map-feather', Number(edgeSelect.value)); });
    clusterSize.addEventListener('input', function () { preview(Number(clusterSize.value), activePosition); });
    clusterSize.addEventListener('change', function () { set('cluster-size', Number(clusterSize.value)); });
    hudSize.disabled = true;
    hudSize.addEventListener('change', function () { set('hud-size', Number(hudSize.value)); });
    document.addEventListener('visibilitychange', refresh);
    window.setInterval(refresh, 1000);
    refresh();
}());
