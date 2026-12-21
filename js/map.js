/* =====================================================================
 * LIFESAVER — MapLibre GL Map Controller
 * ===================================================================== */

window.LIFESAVER_MAP = (() => {
    const CONFIG = window.LIFESAVER_CONFIG;
    const SERVICES = window.LIFESAVER_SERVICES;

    let map = null;
    let mapReady = false;
    let userMarker = null;
    let ambulanceMarker = null;
    let hospitalMarkers = [];
    let currentStyleKey = 'street';
    let onMapClickCallback = null;

    function buildInitialStyle() {
        const sources = {};
        const layers = [];

        Object.entries(CONFIG.TILE_SOURCES).forEach(([key, cfg]) => {
            sources[`base-${key}`] = {
                type: 'raster',
                tiles: cfg.tiles,
                tileSize: 256,
                attribution: cfg.attribution
            };
            layers.push({
                id: `layer-${key}`,
                type: 'raster',
                source: `base-${key}`,
                layout: {
                    visibility: key === 'street' ? 'visible' : 'none'
                },
                minzoom: 0,
                maxzoom: 19
            });
        });

        return {
            version: 8,
            sources,
            layers
        };
    }

    function init(containerId, { onReady, onMapClick } = {}) {
        onMapClickCallback = onMapClick || null;

        map = new maplibregl.Map({
            container: containerId,
            style: buildInitialStyle(),
            center: CONFIG.DEFAULT_CENTER,
            zoom: CONFIG.DEFAULT_ZOOM
        });

        map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');

        map.on('load', () => {
            mapReady = true;

            map.addSource('gps-accuracy', {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] }
            });

            map.addLayer({
                id: 'gps-accuracy-fill',
                type: 'fill',
                source: 'gps-accuracy',
                paint: {
                    'fill-color': '#2563eb',
                    'fill-opacity': 0.12
                }
            });

            map.addLayer({
                id: 'gps-accuracy-border',
                type: 'line',
                source: 'gps-accuracy',
                paint: {
                    'line-color': '#2563eb',
                    'line-width': 1.5,
                    'line-opacity': 0.45
                }
            });

            map.addSource('route', {
                type: 'geojson',
                data: {
                    type: 'Feature',
                    properties: {},
                    geometry: {
                        type: 'LineString',
                        coordinates: []
                    }
                }
            });

            map.addSource('route-traveled', {
                type: 'geojson',
                data: {
                    type: 'Feature',
                    properties: {},
                    geometry: {
                        type: 'LineString',
                        coordinates: []
                    }
                }
            });

            map.addLayer({
                id: 'route-glow',
                type: 'line',
                source: 'route',
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: {
                    'line-color': '#2563eb',
                    'line-width': 16,
                    'line-opacity': 0.22,
                    'line-blur': 10
                }
            });

            map.addLayer({
                id: 'route-core',
                type: 'line',
                source: 'route',
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: {
                    'line-color': '#2563eb',
                    'line-width': 6,
                    'line-opacity': 0.96
                }
            });

            map.addLayer({
                id: 'route-center',
                type: 'line',
                source: 'route',
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: {
                    'line-color': '#ffffff',
                    'line-width': 2,
                    'line-opacity': 0.78,
                    'line-dasharray': [2, 2]
                }
            });

            map.addLayer({
                id: 'route-traveled-line',
                type: 'line',
                source: 'route-traveled',
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: {
                    'line-color': '#10b981',
                    'line-width': 7,
                    'line-opacity': 0.92
                }
            });

            if (typeof onReady === 'function') onReady();
        });

        map.on('click', (e) => {
            if (typeof onMapClickCallback === 'function') {
                onMapClickCallback({ lat: e.lngLat.lat, lng: e.lngLat.lng });
            }
        });

        map.on('error', (e) => {
            console.warn('MapLibre event error:', e?.error?.message || e);
        });

        return map;
    }

    function setBaseStyle(styleKey) {
        if (!mapReady || !CONFIG.TILE_SOURCES[styleKey] || styleKey === currentStyleKey) return;
        Object.keys(CONFIG.TILE_SOURCES).forEach((key) => {
            const layerId = `layer-${key}`;
            if (map.getLayer(layerId)) {
                map.setLayoutProperty(layerId, 'visibility', key === styleKey ? 'visible' : 'none');
            }
        });
        currentStyleKey = styleKey;
        map.triggerRepaint();
    }

    function setCursor(cursor) {
        if (map) {
            map.getCanvas().style.cursor = cursor || '';
        }
    }

    function buildCirclePolygon(lng, lat, radiusMeters, steps = 48) {
        const coords = [];
        const dLat = radiusMeters / 111320;
        const dLng = radiusMeters / Math.max(20, 111320 * Math.cos((lat * Math.PI) / 180));
        for (let i = 0; i <= steps; i++) {
            const angle = (i / steps) * Math.PI * 2;
            coords.push([lng + Math.cos(angle) * dLng, lat + Math.sin(angle) * dLat]);
        }
        return {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: [coords] },
            properties: {}
        };
    }

    function setUserMarker(loc, label = 'Your Location', onDragEnd = null) {
        if (!mapReady || !loc) return;

        if (userMarker) userMarker.remove();

        // Draw translucent GPS accuracy circle colored by real accuracy tier
        const accSrc = map.getSource('gps-accuracy');
        if (accSrc) {
            const radius = Math.min(2000, Math.max(0, loc.acc || 0));
            const tierColor =
                radius <= 50 ? '#16a34a' : radius <= 150 ? '#d97706' : '#dc2626';
            if (map.getLayer('gps-accuracy-fill')) {
                map.setPaintProperty('gps-accuracy-fill', 'fill-color', tierColor);
            }
            if (map.getLayer('gps-accuracy-border')) {
                map.setPaintProperty('gps-accuracy-border', 'line-color', tierColor);
            }
            accSrc.setData({
                type: 'FeatureCollection',
                features: radius >= 5 ? [buildCirclePolygon(loc.lng, loc.lat, radius)] : []
            });
        }

        const el = document.createElement('div');
        el.className = 'user-marker';
        el.innerHTML = '<i class="fas fa-location-dot"></i>';
        el.title = 'Drag to fine-tune your exact location';

        const speedLine =
            loc.speed && loc.speed > 0
                ? `<div class="popup-type">Speed: ${(loc.speed * 3.6).toFixed(0)} km/h</div>`
                : '';
        const altAccLine = Number.isFinite(loc.altitudeAccuracy)
            ? `<div class="popup-type">Altitude Accuracy: ±${Math.round(loc.altitudeAccuracy)}m</div>`
            : '';
        const timeLine = loc.formattedTime
            ? `<div class="popup-type">Updated: ${escapeHtml(loc.formattedTime)}</div>`
            : '';
        const tierLabel = loc.tier?.label ? ` • ${escapeHtml(loc.tier.label)}` : '';

        userMarker = new maplibregl.Marker({ element: el, anchor: 'center', draggable: true })
            .setLngLat([loc.lng, loc.lat])
            .setPopup(
                new maplibregl.Popup({ offset: 26 }).setHTML(`
                    <div class="popup-card">
                        <strong>${escapeHtml(label)}</strong>
                        <div class="popup-type">Lat: ${loc.lat.toFixed(6)}, Lng: ${loc.lng.toFixed(6)}</div>
                        <div class="popup-type">Accuracy: ±${Math.round(loc.acc || 0)}m${tierLabel}</div>
                        ${altAccLine}
                        ${timeLine}
                        ${speedLine}
                    </div>
                `)
            )
            .addTo(map);

        userMarker.on('dragend', () => {
            const lngLat = userMarker.getLngLat();
            if (typeof onDragEnd === 'function') {
                onDragEnd({ lat: lngLat.lat, lng: lngLat.lng });
            }
        });
    }

    function clearHospitals() {
        hospitalMarkers.forEach((m) => m.remove());
        hospitalMarkers = [];
    }

    function renderHospitalMarkers(hospitals, onSelectHospital) {
        clearHospitals();
        if (!mapReady) return;

        hospitals.forEach((h) => {
            const el = document.createElement('div');
            el.className = h.isClinic ? 'hospital-marker clinic' : 'hospital-marker';
            el.dataset.id = h.id;
            el.innerHTML = h.isClinic
                ? '<i class="fas fa-house-medical"></i>'
                : '<i class="fas fa-hospital"></i>';
            el.title = `${h.name} (${h.isClinic ? 'Clinic' : 'Hospital'})`;

            const etaMin = Math.max(1, Math.ceil((h.distance / 35) * 60));

            const popupEl = document.createElement('div');
            popupEl.className = 'popup-card';
            popupEl.innerHTML = `
                <strong>${escapeHtml(h.name)}</strong>
                <div class="popup-type">${escapeHtml(h.type)}${h.openingHours ? ` • ${escapeHtml(h.openingHours)}` : ''}</div>
                <div class="popup-pills">
                    <span class="popup-pill blue">${h.distance.toFixed(1)} km</span>
                    <span class="popup-pill gray">~${etaMin} min</span>
                </div>
                <button type="button" class="popup-action-btn">Select Hospital</button>
            `;

            popupEl.querySelector('.popup-action-btn').addEventListener('click', () => {
                if (typeof onSelectHospital === 'function') onSelectHospital(h.id);
            });

            el.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof onSelectHospital === 'function') onSelectHospital(h.id);
            });

            const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
                .setLngLat([h.lng, h.lat])
                .setPopup(new maplibregl.Popup({ offset: 24 }).setDOMContent(popupEl))
                .addTo(map);

            marker.hospitalId = h.id;
            marker.hospitalData = h;
            hospitalMarkers.push(marker);
        });
    }

    function highlightHospital(hospitalId) {
        let selectedMarker = null;
        hospitalMarkers.forEach((m) => {
            const el = m.getElement();
            if (hospitalId && m.hospitalId === hospitalId) {
                el.classList.add('selected');
                el.style.opacity = '1';
                selectedMarker = m;
            } else {
                el.classList.remove('selected');
                el.style.opacity = hospitalId ? '0.45' : '1';
            }
        });

        if (selectedMarker) {
            const lngLat = selectedMarker.getLngLat();
            map.flyTo({ center: lngLat, zoom: Math.max(map.getZoom(), 14), duration: 900 });
            if (!selectedMarker.getPopup().isOpen()) {
                selectedMarker.togglePopup();
            }
        }
    }

    function closeAllPopups() {
        hospitalMarkers.forEach((m) => {
            const popup = m.getPopup();
            if (popup && popup.isOpen()) popup.remove();
        });
    }

    function setRoute(geometry) {
        if (!mapReady) return;
        const src = map.getSource('route');
        if (!src) return;

        src.setData({
            type: 'Feature',
            properties: {},
            geometry: geometry || { type: 'LineString', coordinates: [] }
        });

        if (geometry && Array.isArray(geometry.coordinates) && geometry.coordinates.length > 1) {
            const coords = geometry.coordinates;
            const bounds = coords.reduce(
                (b, c) => b.extend(c),
                new maplibregl.LngLatBounds(coords[0], coords[0])
            );
            map.fitBounds(bounds, { padding: 70, duration: 1100, maxZoom: 16 });
        }
    }

    function setTraveledRoute(coords) {
        if (!mapReady) return;
        const src = map.getSource('route-traveled');
        if (!src) return;
        src.setData({
            type: 'Feature',
            properties: {},
            geometry: {
                type: 'LineString',
                coordinates: Array.isArray(coords) && coords.length >= 2 ? coords : []
            }
        });
    }

    function clearRoute() {
        setRoute(null);
        setTraveledRoute([]);
        removeAmbulanceMarker();
    }

    function setAmbulancePosition(lng, lat) {
        if (!mapReady) return;
        if (!ambulanceMarker) {
            const el = document.createElement('div');
            el.className = 'ambulance-marker';
            el.innerHTML = '<i class="fas fa-truck-medical"></i>';
            ambulanceMarker = new maplibregl.Marker({ element: el, anchor: 'center' })
                .setLngLat([lng, lat])
                .addTo(map);
        } else {
            ambulanceMarker.setLngLat([lng, lat]);
        }
    }

    function removeAmbulanceMarker() {
        if (ambulanceMarker) {
            ambulanceMarker.remove();
            ambulanceMarker = null;
        }
    }

    function flyToLocation(lat, lng, zoom = 14) {
        if (!mapReady) return;
        map.flyTo({ center: [lng, lat], zoom, duration: 1200 });
    }

    function fitAll(userLoc) {
        if (!mapReady) return;
        const points = [];
        if (userLoc) points.push([userLoc.lng, userLoc.lat]);
        hospitalMarkers.forEach((m) => {
            const ll = m.getLngLat();
            points.push([ll.lng, ll.lat]);
        });
        if (points.length === 0) return;
        if (points.length === 1) {
            map.flyTo({ center: points[0], zoom: 14, duration: 900 });
            return;
        }
        const bounds = points.reduce(
            (b, c) => b.extend(c),
            new maplibregl.LngLatBounds(points[0], points[0])
        );
        map.fitBounds(bounds, { padding: 65, duration: 1000, maxZoom: 15 });
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text == null ? '' : String(text);
        return div.innerHTML;
    }

    return {
        init,
        setBaseStyle,
        setCursor,
        setUserMarker,
        clearHospitals,
        renderHospitalMarkers,
        highlightHospital,
        closeAllPopups,
        setRoute,
        setTraveledRoute,
        clearRoute,
        setAmbulancePosition,
        removeAmbulanceMarker,
        flyToLocation,
        fitAll,
        zoomIn: () => map && map.zoomIn(),
        zoomOut: () => map && map.zoomOut(),
        resetNorth: () => map && map.resetNorth()
    };
})();
