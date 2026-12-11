'use strict';

(function () {
    var controls = document.querySelectorAll('button[data-action]');
    var connection = document.getElementById('connection');
    var hudSize = document.getElementById('hud-size');
    var mapPreview = document.getElementById('map-preview');
    var layouts = ['Standard', '85% centred', '85% left', '85% right', '85% higher', '85% lower'];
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

    function render(state, message) {
        var display = state.display;
        var label = state.ready ? (state.preview ? 'Simulator' : 'Connected') : 'Connecting';
        connection.textContent = message || label;
        connection.parentNode.classList.toggle('ready', state.ready && !message);
        document.getElementById('placement').textContent = state.hosted ? 'Inside cluster style' : '';
        document.getElementById('layout-name').textContent = layouts[state.layout] || 'Standard';
        document.getElementById('layout-status').textContent = state.layoutLimited ? 'Compact layout unavailable'
            : state.canLayout ? 'Changes apply live'
            : display === 'hud' || display === 'off' ? 'Cluster map off'
            : state.hosted ? 'Hosted layout unavailable' : 'Waiting for map controls';
        mapPreview.hidden = display === 'off' || display === 'hud';
        mapPreview.setAttribute('data-layout', state.layout || 0);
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
            if (action === 'display' || action === 'layout') {
                button.setAttribute('aria-pressed', action === 'display' ? display === value : state.layout === Number(value));
                button.disabled = !(action === 'display' ? state.canDisplay : state.canLayout);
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
                render(state);
                return;
            }
            connection.textContent = 'Disconnected';
            connection.parentNode.classList.remove('ready');
            Array.prototype.forEach.call(controls, function (button) { button.disabled = true; });
            hudSize.disabled = true;
        });
    }

    function set(action, value) {
        if (writing) {
            return;
        }
        writing = true;
        change += 1;
        request('POST', 'api/settings', { action: action, value: value }, function (status, state) {
            writing = false;
            if (state) {
                render(state, status === 409 ? 'Setting unavailable' : '');
            } else {
                refresh();
            }
        });
    }

    Array.prototype.forEach.call(controls, function (button) {
        button.disabled = true;
        button.addEventListener('click', function () {
            var action = button.dataset.action;
            var value = button.dataset.value;
            set(action, action === 'layout' ? Number(value) : value);
        });
    });
    hudSize.disabled = true;
    hudSize.addEventListener('change', function () { set('hud-size', Number(hudSize.value)); });
    document.addEventListener('visibilitychange', refresh);
    window.setInterval(refresh, 1000);
    refresh();
}());
