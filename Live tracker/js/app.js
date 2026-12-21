/* =====================================================================
 * LIFESAVER — Main Application Controller
 * ===================================================================== */

(() => {
    const CONFIG = window.LIFESAVER_CONFIG;
    const SERVICES = window.LIFESAVER_SERVICES;
    const MAP = window.LIFESAVER_MAP;

    // ---------- STATE ----------
    const state = {
        userLocation: null,
        locationSource: 'gps', // 'gps' | 'search' | 'map' | 'demo'
        locationLabel: 'Your Location',
        hospitals: [],
        filteredHospitals: [],
        selectedHospitalId: null,
        filterMode: 'all', // 'all' | 'capable' | 'emergency'
        filterText: '',
        searchRangeKm: 10,
        emergencyType: 'trauma',
        currentRoute: null,
        navigationActive: false,
        liveTrackingActive: false,
        pickMode: false,
        watchId: null,
        lastOffRouteToastAt: 0
    };

    // ---------- DOM ----------
    const dom = {
        sidePanel: document.getElementById('sidePanel'),
        panelToggleBtn: document.getElementById('panelToggleBtn'),
        panelToggleIcon: document.getElementById('panelToggleIcon'),
        statusDot: document.getElementById('statusDot'),
        statusText: document.getElementById('statusText'),
        locationSourceLabel: document.getElementById('locationSourceLabel'),
        locationDisplay: document.getElementById('locationDisplay'),
        accBadge: document.getElementById('accBadge'),
        pickOnMapBtn: document.getElementById('pickOnMapBtn'),
        locationSearchInput: document.getElementById('locationSearchInput'),
        clearSearchBtn: document.getElementById('clearSearchBtn'),
        searchResults: document.getElementById('searchResults'),
        gpsFallbackBanner: document.getElementById('gpsFallbackBanner'),
        gpsFallbackMessage: document.getElementById('gpsFallbackMessage'),
        useDemoLocationBtn: document.getElementById('useDemoLocationBtn'),
        emergencySelect: document.getElementById('emergencySelect'),
        rangeSelect: document.getElementById('rangeSelect'),
        protocolBadge: document.getElementById('protocolBadge'),
        protocolToggleBtn: document.getElementById('protocolToggleBtn'),
        protocolList: document.getElementById('protocolList'),
        refreshGpsBtn: document.getElementById('refreshGpsBtn'),
        dispatchBtn: document.getElementById('dispatchBtn'),
        dispatchCard: document.getElementById('dispatchCard'),
        closeDispatchBtn: document.getElementById('closeDispatchBtn'),
        destHospitalName: document.getElementById('destHospitalName'),
        destHospitalAddress: document.getElementById('destHospitalAddress'),
        destTags: document.getElementById('destTags'),
        etaDisplay: document.getElementById('etaDisplay'),
        distanceDisplay: document.getElementById('distanceDisplay'),
        tripStatusDisplay: document.getElementById('tripStatusDisplay'),
        tripProgressPct: document.getElementById('tripProgressPct'),
        progressBarWrap: document.getElementById('progressBarWrap'),
        progressFill: document.getElementById('progressFill'),
        simulateBtn: document.getElementById('simulateBtn'),
        endDispatchBtn: document.getElementById('endDispatchBtn'),
        routeCheckBanner: document.getElementById('routeCheckBanner'),
        routeCheckIcon: document.getElementById('routeCheckIcon'),
        routeCheckTitle: document.getElementById('routeCheckTitle'),
        routeCheckDetail: document.getElementById('routeCheckDetail'),
        rerouteBtn: document.getElementById('rerouteBtn'),
        nextTurnDisplay: document.getElementById('nextTurnDisplay'),
        nextTurnIcon: document.getElementById('nextTurnIcon'),
        nextTurnText: document.getElementById('nextTurnText'),
        nextTurnDistance: document.getElementById('nextTurnDistance'),
        stepsWrapper: document.getElementById('stepsWrapper'),
        stepsToggleBtn: document.getElementById('stepsToggleBtn'),
        stepsCount: document.getElementById('stepsCount'),
        stepsChevron: document.getElementById('stepsChevron'),
        stepsList: document.getElementById('stepsList'),
        hospitalSectionTitle: document.getElementById('hospitalSectionTitle'),
        hospitalCount: document.getElementById('hospitalCount'),
        capabilitySummary: document.getElementById('capabilitySummary'),
        hospitalFilterInput: document.getElementById('hospitalFilterInput'),
        hospitalListContainer: document.getElementById('hospitalListContainer'),
        mapPickBanner: document.getElementById('mapPickBanner'),
        cancelPickBtn: document.getElementById('cancelPickBtn'),
        zoomInBtn: document.getElementById('zoomInBtn'),
        zoomOutBtn: document.getElementById('zoomOutBtn'),
        resetNorthBtn: document.getElementById('resetNorthBtn'),
        centerUserBtn: document.getElementById('centerUserBtn'),
        fitAllBtn: document.getElementById('fitAllBtn'),
        toastContainer: document.getElementById('toastContainer')
    };

    // ---------- HELPERS ----------
    function updateStatus(text, tone = 'ok') {
        dom.statusText.textContent = text;
        dom.statusDot.classList.remove('warning', 'error');
        if (tone === 'warning') dom.statusDot.classList.add('warning');
        if (tone === 'error') dom.statusDot.classList.add('error');
    }

    function showToast(message, type = 'info', durationMs = 3400) {
        // Prevent duplicate stacked toasts with the exact same message
        const existing = Array.from(dom.toastContainer.querySelectorAll('.toast span')).find(
            (el) => el.textContent === message
        );
        if (existing) return;

        const iconMap = {
            success: 'fa-circle-check',
            error: 'fa-circle-exclamation',
            info: 'fa-circle-info'
        };
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `<i class="fas ${iconMap[type] || iconMap.info}"></i><span></span>`;
        toast.querySelector('span').textContent = message;
        dom.toastContainer.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transition = 'opacity 0.25s ease';
            setTimeout(() => toast.remove(), 260);
        }, durationMs);
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text == null ? '' : String(text);
        return div.innerHTML;
    }

    function getSelectedHospital() {
        return state.hospitals.find((h) => h.id === state.selectedHospitalId) || null;
    }

    // ---------- PROTOCOL UI ----------
    function renderProtocol() {
        const protocol = CONFIG.PROTOCOLS[state.emergencyType] || CONFIG.PROTOCOLS.general;
        dom.protocolBadge.textContent = protocol.badge;
        dom.protocolList.innerHTML = protocol.steps
            .map((step) => `<li>${escapeHtml(step)}</li>`)
            .join('');
    }

    // ---------- LOCATION ----------
    let lastReverseKey = '';
    let detectedAreaName = '';

    function updateLocationUI() {
        if (!state.userLocation) return;
        const { lat, lng, acc } = state.userLocation;
        const sourceLabels = {
            gps: 'LIVE GPS',
            search: 'SEARCHED',
            map: 'MAP PIN',
            demo: 'DEMO'
        };
        const baseLabel = sourceLabels[state.locationSource] || 'CURRENT LOCATION';
        dom.locationSourceLabel.textContent = detectedAreaName
            ? `${baseLabel} • ${detectedAreaName}`
            : `${baseLabel} LOCATION`;
        dom.locationDisplay.textContent = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

        const roundedAcc = Math.round(acc || 0);
        dom.accBadge.textContent = roundedAcc > 1000 ? `±${(roundedAcc / 1000).toFixed(1)}km` : `±${roundedAcc}m`;

        if (roundedAcc < 30) {
            dom.accBadge.style.background = '#166534';
            dom.accBadge.style.color = '#86efac';
        } else if (roundedAcc < 120) {
            dom.accBadge.style.background = '#854d0e';
            dom.accBadge.style.color = '#fde047';
        } else {
            dom.accBadge.style.background = '#9a3412';
            dom.accBadge.style.color = '#fdba74';
        }
    }

    async function refreshAreaName(lat, lng) {
        const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
        if (key === lastReverseKey) return;
        lastReverseKey = key;
        const name = await SERVICES.reverseGeocode(lat, lng);
        if (name && lastReverseKey === key) {
            detectedAreaName = name;
            updateLocationUI();
        }
    }

    const SAVED_PIN_KEY = 'lifesaver_exact_pin_v1';

    function saveExactPin(lat, lng) {
        try {
            localStorage.setItem(SAVED_PIN_KEY, JSON.stringify({ lat, lng, savedAt: Date.now() }));
        } catch {}
    }

    function loadSavedPin() {
        try {
            const raw = localStorage.getItem(SAVED_PIN_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (Number.isFinite(parsed?.lat) && Number.isFinite(parsed?.lng)) return parsed;
        } catch {}
        return null;
    }

    function handleUserPinDrag({ lat, lng }) {
        stopWatchGPS();
        saveExactPin(lat, lng);
        const wasNavigating = state.navigationActive;
        applyUserLocation(
            { lat, lng, acc: 5, speed: 0 },
            { source: 'map', label: 'Adjusted Pin (Exact)', fly: false, scan: true }
        );
        if (wasNavigating && state.selectedHospitalId) {
            triggerDispatch();
        }
        showToast('Exact pin saved (±5m).', 'success');
    }

    function applyUserLocation(loc, { source = 'gps', label = 'Your Location', fly = true, scan = true } = {}) {
        state.userLocation = loc;
        state.locationSource = source;
        state.locationLabel = label;

        dom.gpsFallbackBanner.classList.add('hidden');
        updateLocationUI();
        MAP.setUserMarker(loc, label, handleUserPinDrag);
        refreshAreaName(loc.lat, loc.lng);

        if (fly) MAP.flyToLocation(loc.lat, loc.lng, 15);
        if (scan) scanNearbyHospitals();
    }

    function startGPS(preferSavedPin = true) {
        stopWatchGPS();

        if (!navigator.geolocation) {
            updateStatus('GPS Unavailable', 'warning');
            dom.gpsFallbackMessage.textContent = 'Geolocation is not supported in this browser.';
            dom.gpsFallbackBanner.classList.remove('hidden');
            return;
        }

        updateStatus('Calibrating GPS', 'warning');

        let hasLockedInitial = false;
        let bestAccuracy = Infinity;
        let lowAccWarned = false;
        const recentSamples = [];

        // Accuracy-weighted smoothing (weight = 1 / acc^2) reduces random GPS jitter
        // while keeping the sharpest hardware readings dominant.
        function smoothPosition(sample) {
            const now = Date.now();
            // Keep only recent samples (last 10s) within 150m of the newest reading
            recentSamples.push({ ...sample, ts: now });
            while (recentSamples.length > 0 && now - recentSamples[0].ts > 10000) {
                recentSamples.shift();
            }
            // If user is moving fast (> 1.5 m/s), trust the raw latest sample directly
            if (sample.speed && sample.speed > 1.5) {
                return sample;
            }
            const good = recentSamples.filter((s) => s.acc <= Math.max(80, sample.acc * 1.5));
            if (good.length < 2) return sample;

            let sumW = 0;
            let sumLat = 0;
            let sumLng = 0;
            for (const s of good) {
                const effAcc = Math.max(5, s.acc || 50);
                const w = 1 / (effAcc * effAcc);
                sumW += w;
                sumLat += s.lat * w;
                sumLng += s.lng * w;
            }
            return {
                lat: sumLat / sumW,
                lng: sumLng / sumW,
                acc: Math.min(...good.map((s) => s.acc)),
                speed: sample.speed || 0
            };
        }

        // Single watchPosition stream avoids duplicate callbacks/toasts
        // and continuously sharpens the fix as better GPS/Wi-Fi samples arrive.
        state.watchId = navigator.geolocation.watchPosition(
            (pos) => {
                if (state.locationSource !== 'gps' && hasLockedInitial) return;

                const raw = {
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    acc: pos.coords.accuracy,
                    speed: pos.coords.speed || 0
                };

                // Only use saved exact pin on initial auto-load when browser GPS is coarse (>100m)
                if (preferSavedPin && !hasLockedInitial && raw.acc > 100) {
                    const saved = loadSavedPin();
                    if (saved && SERVICES.getDistanceKm(saved.lat, saved.lng, raw.lat, raw.lng) <= 2) {
                        hasLockedInitial = true;
                        stopWatchGPS();
                        applyUserLocation(
                            { lat: saved.lat, lng: saved.lng, acc: 5, speed: 0 },
                            { source: 'map', label: 'Saved Exact Pin', fly: true, scan: true }
                        );
                        showToast('Using your saved exact pin (browser GPS was coarse).', 'info', 4200);
                        return;
                    }
                }

                // Reject coarse/noisy jumps when we already have a sharper GPS lock
                if (hasLockedInitial && state.userLocation) {
                    const movedMeters = SERVICES.getDistanceKm(
                        state.userLocation.lat,
                        state.userLocation.lng,
                        raw.lat,
                        raw.lng
                    ) * 1000;
                    const significantlyWorse = raw.acc > Math.max(150, bestAccuracy * 2.2);
                    if (significantlyWorse && movedMeters < raw.acc) {
                        return;
                    }
                }

                const incoming = smoothPosition(raw);
                const improvedLock = hasLockedInitial && incoming.acc < bestAccuracy * 0.65 && incoming.acc < 150;
                if (incoming.acc < bestAccuracy) {
                    bestAccuracy = incoming.acc;
                }

                if (!hasLockedInitial) {
                    hasLockedInitial = true;
                    applyUserLocation(incoming, {
                        source: 'gps',
                        label: 'Your Current Position',
                        fly: true,
                        scan: true
                    });

                    if (incoming.acc > 100 && !lowAccWarned) {
                        lowAccWarned = true;
                        showToast(
                            `Browser GPS is coarse (±${Math.round(incoming.acc)}m). Drag the blue pin onto your exact building to save it.`,
                            'info',
                            5500
                        );
                    } else {
                        showToast(`GPS locked (±${Math.round(incoming.acc)}m).`, 'success');
                    }
                } else {
                    state.userLocation = incoming;
                    updateLocationUI();
                    MAP.setUserMarker(state.userLocation, 'Your Current Position', handleUserPinDrag);
                    refreshAreaName(incoming.lat, incoming.lng);

                    if (improvedLock && !state.navigationActive) {
                        MAP.flyToLocation(incoming.lat, incoming.lng, 16);
                        showToast(`GPS accuracy improved to ±${Math.round(incoming.acc)}m`, 'success');
                    }
                }

                if (state.navigationActive && state.currentRoute) {
                    updateLiveProgress(state.liveTrackingActive);
                }
            },
            (err) => {
                if (hasLockedInitial) return;
                console.warn('GPS error:', err);
                const msgMap = {
                    1: 'Location permission denied. Search a place, click the map, or use demo mode.',
                    2: 'GPS position unavailable. Search a place or try demo mode.',
                    3: 'GPS request timed out. Search a place or try demo mode.'
                };
                updateStatus('GPS Needed', 'warning');
                dom.gpsFallbackMessage.textContent = msgMap[err.code] || 'Unable to acquire GPS signal.';
                dom.gpsFallbackBanner.classList.remove('hidden');
                if (!state.userLocation) {
                    dom.locationDisplay.textContent = 'Location not set';
                }
            },
            { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
        );
    }

    function stopWatchGPS() {
        if (state.watchId !== null && navigator.geolocation) {
            navigator.geolocation.clearWatch(state.watchId);
            state.watchId = null;
        }
    }

    function setPickMode(enabled) {
        state.pickMode = enabled;
        dom.pickOnMapBtn.classList.toggle('active', enabled);
        dom.mapPickBanner.classList.toggle('hidden', !enabled);
        MAP.setCursor(enabled ? 'crosshair' : '');
    }

    // ---------- LOCATION SEARCH (NOMINATIM) ----------
    let searchDebounceTimer = null;

    async function handleSearchInput() {
        const query = dom.locationSearchInput.value.trim();
        dom.clearSearchBtn.classList.toggle('hidden', !query);

        clearTimeout(searchDebounceTimer);
        if (query.length < 3) {
            dom.searchResults.classList.add('hidden');
            dom.searchResults.innerHTML = '';
            return;
        }

        searchDebounceTimer = setTimeout(async () => {
            try {
                const results = await SERVICES.searchLocations(query);
                if (results.length === 0) {
                    dom.searchResults.innerHTML =
                        '<li class="search-result-item"><span>No matching locations found.</span></li>';
                } else {
                    dom.searchResults.innerHTML = results
                        .map(
                            (item, idx) =>
                                `<li class="search-result-item" role="option" data-idx="${idx}">
                                    <i class="fas fa-location-dot"></i>
                                    <span>${escapeHtml(item.label)}</span>
                                </li>`
                        )
                        .join('');

                    dom.searchResults.querySelectorAll('[data-idx]').forEach((li) => {
                        li.addEventListener('click', () => {
                            const chosen = results[Number(li.dataset.idx)];
                            if (!chosen) return;
                            stopWatchGPS();
                            endDispatch(true);
                            dom.locationSearchInput.value = chosen.label.split(',')[0];
                            dom.searchResults.classList.add('hidden');
                            applyUserLocation(
                                { lat: chosen.lat, lng: chosen.lng, acc: 25, speed: 0 },
                                { source: 'search', label: chosen.label.split(',')[0], fly: true, scan: true }
                            );
                            showToast(`Location set to ${chosen.label.split(',')[0]}`, 'success');
                        });
                    });
                }
                dom.searchResults.classList.remove('hidden');
            } catch (err) {
                console.warn('Geocoding failed:', err);
                showToast('Location search unavailable right now.', 'error');
            }
        }, 380);
    }

    // ---------- HOSPITAL SEARCH & FILTERING ----------
    async function scanNearbyHospitals() {
        if (!state.userLocation) return;

        updateStatus('Scanning Hospitals', 'warning');
        dom.hospitalSectionTitle.textContent = `Nearby Hospitals • ${state.searchRangeKm}km`;
        dom.hospitalCount.textContent = '...';
        dom.hospitalListContainer.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-spinner fa-spin" style="color:#2563eb;"></i>
                <p>Scanning hospitals within ${state.searchRangeKm} km...</p>
            </div>
        `;

        state.hospitals = [];
        state.filteredHospitals = [];
        state.selectedHospitalId = null;
        dom.dispatchBtn.disabled = true;
        MAP.clearHospitals();

        try {
            const { hospitals } = await SERVICES.fetchNearbyHospitals(
                state.userLocation.lat,
                state.userLocation.lng,
                state.searchRangeKm
            );
            state.hospitals = hospitals;
            applyHospitalFilters();

            if (hospitals.length > 0) {
                updateStatus(`${hospitals.length} Hospitals Found`, 'ok');
                showToast(`Found ${hospitals.length} nearby hospitals.`, 'success');
            } else {
                updateStatus('No Hospitals Nearby', 'warning');
                showToast(`No hospitals found within ${state.searchRangeKm} km. Try a wider radius.`, 'info');
            }
        } catch (err) {
            console.error('Hospital fetch failed:', err);
            updateStatus('Scan Failed', 'error');
            dom.hospitalCount.textContent = 'Error';
            dom.hospitalListContainer.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-triangle-exclamation" style="color:#e11d48;"></i>
                    <p>Could not reach hospital directory right now.</p>
                    <button type="button" class="btn btn-secondary" id="retryScanBtn" style="margin:12px auto 0;padding:9px 14px;font-size:12px;">
                        <i class="fas fa-rotate-right"></i> Retry Scan
                    </button>
                </div>
            `;
            document.getElementById('retryScanBtn')?.addEventListener('click', scanNearbyHospitals);
            showToast('Failed to fetch nearby hospitals. Please retry.', 'error');
        }
    }

    function applyHospitalFilters() {
        const text = state.filterText.trim().toLowerCase();
        const rule = CONFIG.CAPABILITY_RULES?.[state.emergencyType] || CONFIG.CAPABILITY_RULES?.general;
        const preferEmergency = CONFIG.PROTOCOLS[state.emergencyType]?.preferEmergency;

        let excludedCount = 0;
        const evaluated = state.hospitals.map((h) => {
            const cap = SERVICES.evaluateHospitalCapability(h, state.emergencyType);
            if (!cap.eligible) excludedCount += 1;
            return { ...h, capability: cap };
        });

        let list = evaluated.filter((h) => {
            if (state.filterMode === 'capable' && !h.capability.eligible) return false;
            if (state.filterMode === 'emergency' && !h.isEmergency) return false;
            if (text && !h.name.toLowerCase().includes(text) && !h.address.toLowerCase().includes(text)) {
                return false;
            }
            return true;
        });

        // Sort: verified first, then OSM tagged, then emergency-capable, then distance
        const rank = { verified: 0, osm: 1, likely: 2, unverified: 3, excluded: 4 };
        list = [...list].sort((a, b) => {
            if (state.emergencyType !== 'general') {
                const ra = rank[a.capability.confidence] ?? 3;
                const rb = rank[b.capability.confidence] ?? 3;
                if (ra !== rb) return ra - rb;
            }
            if (preferEmergency && a.isEmergency !== b.isEmergency) {
                return a.isEmergency ? -1 : 1;
            }
            return a.distance - b.distance;
        });

        // If the selected hospital was filtered out after switching emergency type, clear selection
        if (state.selectedHospitalId && !list.some((h) => h.id === state.selectedHospitalId)) {
            clearSelection();
            showToast(`Previous hospital excluded for ${rule.label}.`, 'info');
        }

        state.filteredHospitals = list;
        dom.hospitalCount.textContent = `${list.length} shown`;

        if (state.hospitals.length > 0 && state.emergencyType !== 'general') {
            dom.capabilitySummary.classList.remove('hidden');
            if (state.filterMode === 'capable') {
                dom.capabilitySummary.textContent =
                    `Filtered for ${rule.label}: ${excludedCount} clinic/incompatible facilities removed. Always call 108 or hospital to confirm.`;
            } else {
                dom.capabilitySummary.textContent =
                    `Showing all hospitals (${excludedCount} may not support ${rule.label}).`;
            }
        } else {
            dom.capabilitySummary.classList.add('hidden');
        }

        renderHospitalList();
        MAP.renderHospitalMarkers(list, (hospitalId) => selectHospital(hospitalId));
        if (state.selectedHospitalId) {
            MAP.highlightHospital(state.selectedHospitalId);
        }
    }

    function renderHospitalList() {
        if (state.filteredHospitals.length === 0) {
            dom.hospitalListContainer.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-hospital"></i>
                    <p>No capable hospitals found in this range. Try a wider radius or switch to "Show All".</p>
                </div>
            `;
            return;
        }

        dom.hospitalListContainer.innerHTML = '';
        state.filteredHospitals.forEach((h) => {
            const etaMin = Math.max(1, Math.ceil((h.distance / 35) * 60));
            const cap = h.capability || { badge: h.type, confidence: 'unverified', reason: '' };
            const item = document.createElement('div');
            item.className = 'hospital-item';
            if (h.id === state.selectedHospitalId) item.classList.add('selected');
            item.dataset.id = h.id;
            if (cap.reason) item.title = cap.reason;
            item.innerHTML = `
                <div class="hospital-info">
                    <div class="hospital-name">${escapeHtml(h.name)}</div>
                    <div class="hospital-meta">
                        <span class="hospital-distance">${h.distance.toFixed(1)} km</span>
                        <span class="hospital-eta">~${etaMin} min</span>
                        <span class="cap-badge ${escapeHtml(cap.confidence)}">${escapeHtml(cap.badge)}</span>
                    </div>
                </div>
                <span class="hospital-type ${h.isClinic ? 'clinic' : (h.isEmergency ? 'trauma' : '')}">${escapeHtml(h.type)}</span>
            `;
            item.addEventListener('click', () => selectHospital(h.id));
            dom.hospitalListContainer.appendChild(item);
        });
    }

    function selectHospital(hospitalId) {
        const hospital = state.hospitals.find((h) => h.id === hospitalId);
        if (!hospital) return;

        stopSimulation();
        state.selectedHospitalId = hospitalId;
        state.navigationActive = false;
        state.currentRoute = null;
        MAP.clearRoute();

        dom.hospitalListContainer.querySelectorAll('.hospital-item').forEach((el) => {
            el.classList.toggle('selected', el.dataset.id === hospitalId);
            if (el.dataset.id === hospitalId) {
                el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        });

        MAP.highlightHospital(hospitalId);

        dom.dispatchBtn.disabled = false;
        dom.dispatchCard.classList.add('active');
        dom.destHospitalName.textContent = hospital.name;
        dom.destHospitalAddress.textContent = hospital.address;

        const tags = [
            `<span class="dest-tag ${hospital.isEmergency ? 'trauma' : ''}">${escapeHtml(hospital.type)}</span>`
        ];
        if (hospital.openingHours) {
            tags.push(`<span class="dest-tag"><i class="far fa-clock"></i> ${escapeHtml(hospital.openingHours)}</span>`);
        }
        if (hospital.phone) {
            tags.push(
                `<a class="dest-tag phone" href="tel:${escapeHtml(hospital.phone.replace(/\s+/g, ''))}">` +
                    `<i class="fas fa-phone"></i> ${escapeHtml(hospital.phone)}</a>`
            );
        }
        dom.destTags.innerHTML = tags.join('');

        dom.distanceDisplay.textContent = hospital.distance.toFixed(1);
        dom.etaDisplay.textContent = Math.max(1, Math.ceil((hospital.distance / 35) * 60));
        dom.tripStatusDisplay.textContent = 'Selected';
        dom.tripProgressPct.textContent = '0%';
        updateProgressBar(0);

        dom.simulateBtn.classList.add('hidden');
        dom.endDispatchBtn.classList.add('hidden');
        dom.routeCheckBanner.classList.add('hidden');
        dom.rerouteBtn.classList.add('hidden');
        dom.nextTurnDisplay.classList.add('hidden');
        dom.stepsWrapper.classList.add('hidden');
        dom.stepsList.classList.add('hidden');
        dom.stepsToggleBtn.setAttribute('aria-expanded', 'false');

        updateStatus('Hospital Selected', 'ok');
    }

    function clearSelection() {
        endDispatch(false);
        state.selectedHospitalId = null;
        dom.dispatchBtn.disabled = true;
        dom.dispatchCard.classList.remove('active');
        dom.hospitalListContainer.querySelectorAll('.hospital-item').forEach((el) => {
            el.classList.remove('selected');
        });
        MAP.closeAllPopups();
        MAP.highlightHospital(null);
        updateStatus(state.hospitals.length ? `${state.hospitals.length} Hospitals Found` : 'Ready', 'ok');
    }

    // ---------- DISPATCH & ROUTING ----------
    function updateProgressBar(pct) {
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        dom.progressFill.style.width = `${clamped}%`;
        dom.tripProgressPct.textContent = `${clamped}%`;
        dom.progressBarWrap.setAttribute('aria-valuenow', String(clamped));
    }

    async function triggerDispatch() {
        const hospital = getSelectedHospital();
        if (!hospital || !state.userLocation) return;

        stopSimulation();
        MAP.closeAllPopups();
        state.navigationActive = true;
        updateStatus('Calculating Route', 'warning');

        dom.dispatchCard.classList.add('active');
        dom.tripStatusDisplay.textContent = 'Routing...';
        dom.nextTurnDisplay.classList.remove('hidden');
        dom.nextTurnText.textContent = 'Finding fastest driving route...';
        dom.nextTurnDistance.textContent = '';

        try {
            const route = await SERVICES.fetchDrivingRoute(
                state.userLocation.lng,
                state.userLocation.lat,
                hospital.lng,
                hospital.lat
            );

            state.currentRoute = route;
            MAP.setRoute(route.geometry);

            const distKm = (route.distance / 1000).toFixed(1);
            const etaMin = Math.max(1, Math.ceil(route.duration / 60));

            dom.distanceDisplay.textContent = distKm;
            dom.etaDisplay.textContent = etaMin;
            dom.tripStatusDisplay.textContent = 'Route Ready';
            updateProgressBar(0);

            const steps = route.legs?.[0]?.steps || [];
            renderTurnSteps(steps);
            showStepAt(0, steps);

            dom.simulateBtn.classList.remove('hidden');
            dom.simulateBtn.innerHTML = '<i class="fas fa-location-arrow"></i><span>Start Live Drive</span>';
            dom.endDispatchBtn.classList.remove('hidden');

            updateStatus('Route Active', 'ok');
            showToast(`Route ready: ${distKm} km (~${etaMin} min)`, 'success');
        } catch (err) {
            console.error('Routing failed:', err);
            dom.tripStatusDisplay.textContent = 'Route Error';
            dom.nextTurnText.textContent = 'Unable to calculate driving route right now.';
            updateStatus('Route Error', 'error');
            showToast('Routing service failed. Please try again.', 'error');
        }
    }

    function renderTurnSteps(steps) {
        dom.stepsCount.textContent = String(steps.length);
        dom.stepsWrapper.classList.toggle('hidden', steps.length === 0);
        dom.stepsList.innerHTML = steps
            .map(
                (step, idx) => `
                    <li data-step-idx="${idx}">
                        ${escapeHtml(SERVICES.formatStepInstruction(step))}
                        <span class="step-meta">${SERVICES.formatDistance(step.distance)}</span>
                    </li>
                `
            )
            .join('');
    }

    function showStepAt(index, steps) {
        if (!steps || steps.length === 0) return;
        const clamped = Math.max(0, Math.min(steps.length - 1, index));
        const step = steps[clamped];
        dom.nextTurnText.textContent = SERVICES.formatStepInstruction(step);
        dom.nextTurnDistance.textContent = SERVICES.formatDistance(step.distance);
        dom.nextTurnIcon.innerHTML = `<i class="fas ${SERVICES.getStepIconClass(step)}"></i>`;

        dom.stepsList.querySelectorAll('li').forEach((li, idx) => {
            li.classList.toggle('active-step', idx === clamped);
        });
    }

    function updateLiveProgress(followUser = false) {
        const hospital = getSelectedHospital();
        if (!state.currentRoute || !state.userLocation || !hospital) return;

        const coords = state.currentRoute.geometry?.coordinates || [];
        const steps = state.currentRoute.legs?.[0]?.steps || [];
        const analysis = SERVICES.analyzeRoutePosition(
            state.userLocation.lat,
            state.userLocation.lng,
            coords
        );

        const totalMin = Math.max(1, state.currentRoute.duration / 60);
        const progressPct = analysis.fraction * 100;

        updateProgressBar(progressPct);
        dom.distanceDisplay.textContent = analysis.remainingKm.toFixed(1);

        if (state.userLocation.speed && state.userLocation.speed > 1.5) {
            const speedKmh = state.userLocation.speed * 3.6;
            dom.etaDisplay.textContent = Math.max(1, Math.ceil((analysis.remainingKm / speedKmh) * 60));
        } else {
            dom.etaDisplay.textContent = Math.max(0, Math.ceil(totalMin * (1 - analysis.fraction)));
        }

        // Draw green trail showing path already covered along the route
        MAP.setTraveledRoute(analysis.traveledCoords);

        if (steps.length > 0) {
            const stepIdx = Math.min(steps.length - 1, Math.floor(analysis.fraction * steps.length));
            showStepAt(stepIdx, steps);
        }

        // Smoothly follow user's live GPS location when Live Drive is active
        if (followUser) {
            MAP.flyToLocation(state.userLocation.lat, state.userLocation.lng, 16);
        }

        // Verify whether user is on the right path
        const directHospitalKm = SERVICES.getDistanceKm(
            state.userLocation.lat,
            state.userLocation.lng,
            hospital.lat,
            hospital.lng
        );

        if (state.liveTrackingActive) {
            dom.routeCheckBanner.classList.remove('hidden', 'off-route', 'arrived');

            if (directHospitalKm <= 0.06 || analysis.remainingKm <= 0.05) {
                dom.routeCheckBanner.classList.add('arrived');
                dom.routeCheckIcon.className = 'fas fa-flag-checkered';
                dom.routeCheckTitle.textContent = 'Arrived at Hospital';
                dom.routeCheckDetail.textContent = 'You have reached the destination.';
                dom.rerouteBtn.classList.add('hidden');
                dom.tripStatusDisplay.textContent = 'Arrived';
                dom.etaDisplay.textContent = '0';
                dom.distanceDisplay.textContent = '0.0';
                updateProgressBar(100);
                updateStatus('Arrived at Hospital', 'ok');
                showToast('You have arrived at the hospital!', 'success');
                state.liveTrackingActive = false;
                dom.simulateBtn.innerHTML = '<i class="fas fa-location-arrow"></i><span>Start Live Drive</span>';
                return;
            }

            // Allow a GPS accuracy buffer, capped reasonably so indoor drift doesn't spam false alerts
            const accBuffer = Math.min(180, Math.max(25, (state.userLocation.acc || 20) * 0.6));
            const offRouteThresholdM = 75 + accBuffer;

            if (analysis.offRouteMeters > offRouteThresholdM) {
                dom.routeCheckBanner.classList.add('off-route');
                dom.routeCheckIcon.className = 'fas fa-triangle-exclamation';
                dom.routeCheckTitle.textContent = 'Off Route Detected';
                dom.routeCheckDetail.textContent =
                    `You are ${SERVICES.formatDistance(analysis.offRouteMeters)} away from the planned path.`;
                dom.rerouteBtn.classList.remove('hidden');
                dom.tripStatusDisplay.textContent = 'Off Route';
                updateStatus('Off Route!', 'error');

                const now = Date.now();
                if (now - state.lastOffRouteToastAt > 12000) {
                    state.lastOffRouteToastAt = now;
                    showToast('Off route! Tap Reroute to update from your current location.', 'error');
                }
            } else {
                dom.routeCheckIcon.className = 'fas fa-circle-check';
                dom.routeCheckTitle.textContent = 'On Right Path';
                dom.routeCheckDetail.textContent =
                    `Tracking live GPS (±${Math.round(state.userLocation.acc || 0)}m) • ${Math.round(analysis.offRouteMeters)}m from route`;
                dom.rerouteBtn.classList.add('hidden');
                dom.tripStatusDisplay.textContent = 'On Route';
                updateStatus('Live Path Verified', 'ok');
            }
        }
    }

    // ---------- LIVE GPS DRIVE TRACKING ----------
    function toggleSimulation() {
        if (!state.currentRoute?.geometry?.coordinates?.length) return;

        if (state.liveTrackingActive) {
            state.liveTrackingActive = false;
            dom.simulateBtn.innerHTML = '<i class="fas fa-location-arrow"></i><span>Start Live Drive</span>';
            dom.routeCheckBanner.classList.add('hidden');
            dom.tripStatusDisplay.textContent = 'Route Ready';
            updateStatus('Route Active', 'ok');
            showToast('Live drive tracking paused.', 'info');
            return;
        }

        state.liveTrackingActive = true;
        dom.simulateBtn.innerHTML = '<i class="fas fa-pause"></i><span>Pause Tracking</span>';
        dom.routeCheckBanner.classList.remove('hidden');

        // Ensure live GPS watcher is active so the map follows the real user
        if (state.locationSource !== 'gps') {
            showToast('Switching to live GPS to track your real movement.', 'info');
            startGPS();
        } else if (state.userLocation) {
            MAP.setUserMarker(state.userLocation, 'Your Current Position', handleUserPinDrag);
            updateLiveProgress(true);
            showToast('Live drive tracking started. Follow the blue route!', 'success');
        }
    }

    function stopSimulation() {
        state.liveTrackingActive = false;
    }

    function endDispatch(silent = false) {
        stopSimulation();
        state.navigationActive = false;
        state.currentRoute = null;
        MAP.clearRoute();

        dom.simulateBtn.classList.add('hidden');
        dom.endDispatchBtn.classList.add('hidden');
        dom.routeCheckBanner.classList.add('hidden');
        dom.rerouteBtn.classList.add('hidden');
        dom.nextTurnDisplay.classList.add('hidden');
        dom.stepsWrapper.classList.add('hidden');
        dom.tripStatusDisplay.textContent = getSelectedHospital() ? 'Selected' : 'Idle';
        updateProgressBar(0);

        if (!silent) {
            updateStatus('Route Ended', 'ok');
            showToast('Dispatch route cleared.', 'info');
        }
    }

    // ---------- EVENT BINDINGS ----------
    function bindEvents() {
        dom.refreshGpsBtn.addEventListener('click', () => startGPS(false));
        dom.dispatchBtn.addEventListener('click', triggerDispatch);
        dom.closeDispatchBtn.addEventListener('click', clearSelection);
        dom.simulateBtn.addEventListener('click', toggleSimulation);
        dom.endDispatchBtn.addEventListener('click', () => endDispatch(false));
        dom.rerouteBtn.addEventListener('click', () => {
            showToast('Recalculating route from your current location...', 'info');
            triggerDispatch();
        });

        dom.useDemoLocationBtn.addEventListener('click', () => {
            stopWatchGPS();
            applyUserLocation(
                { ...CONFIG.DEMO_LOCATION, speed: 0 },
                { source: 'demo', label: CONFIG.DEMO_LOCATION.label, fly: true, scan: true }
            );
            showToast('Demo location loaded for testing.', 'info');
        });

        dom.emergencySelect.addEventListener('change', (e) => {
            state.emergencyType = e.target.value;
            renderProtocol();
            if (state.hospitals.length > 0) applyHospitalFilters();
        });

        dom.rangeSelect.addEventListener('change', (e) => {
            state.searchRangeKm = parseInt(e.target.value, 10);
            dom.hospitalSectionTitle.textContent = `Nearby Hospitals • ${state.searchRangeKm}km`;
            if (state.userLocation) scanNearbyHospitals();
        });

        dom.protocolToggleBtn.addEventListener('click', () => {
            const isHidden = dom.protocolList.classList.toggle('hidden');
            dom.protocolToggleBtn.setAttribute('aria-expanded', String(!isHidden));
            dom.protocolToggleBtn.innerHTML = `<i class="fas fa-chevron-${isHidden ? 'down' : 'up'}"></i>`;
        });

        dom.stepsToggleBtn.addEventListener('click', () => {
            const isHidden = dom.stepsList.classList.toggle('hidden');
            dom.stepsToggleBtn.setAttribute('aria-expanded', String(!isHidden));
            dom.stepsChevron.className = `fas fa-chevron-${isHidden ? 'down' : 'up'}`;
        });

        document.querySelectorAll('.chip[data-filter]').forEach((chip) => {
            chip.addEventListener('click', () => {
                document.querySelectorAll('.chip[data-filter]').forEach((c) => c.classList.remove('active'));
                chip.classList.add('active');
                state.filterMode = chip.dataset.filter;
                applyHospitalFilters();
            });
        });

        dom.hospitalFilterInput.addEventListener('input', (e) => {
            state.filterText = e.target.value;
            applyHospitalFilters();
        });

        dom.locationSearchInput.addEventListener('input', handleSearchInput);
        dom.clearSearchBtn.addEventListener('click', () => {
            dom.locationSearchInput.value = '';
            dom.clearSearchBtn.classList.add('hidden');
            dom.searchResults.classList.add('hidden');
            dom.searchResults.innerHTML = '';
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.search-wrapper')) {
                dom.searchResults.classList.add('hidden');
            }
        });

        dom.pickOnMapBtn.addEventListener('click', () => setPickMode(!state.pickMode));
        dom.cancelPickBtn.addEventListener('click', () => setPickMode(false));

        // Map style switcher
        document.querySelectorAll('.style-btn[data-style]').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.style-btn[data-style]').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                MAP.setBaseStyle(btn.dataset.style);
            });
        });

        // Map controls
        dom.zoomInBtn.addEventListener('click', () => MAP.zoomIn());
        dom.zoomOutBtn.addEventListener('click', () => MAP.zoomOut());
        dom.resetNorthBtn.addEventListener('click', () => MAP.resetNorth());
        dom.centerUserBtn.addEventListener('click', () => {
            if (state.userLocation) {
                MAP.flyToLocation(state.userLocation.lat, state.userLocation.lng, 15);
            } else {
                showToast('Set your location first via GPS, search, or map click.', 'info');
            }
        });
        dom.fitAllBtn.addEventListener('click', () => MAP.fitAll(state.userLocation));

        // Mobile drawer toggle
        dom.panelToggleBtn.addEventListener('click', () => {
            const collapsed = dom.sidePanel.classList.toggle('collapsed');
            dom.panelToggleIcon.className = `fas fa-chevron-${collapsed ? 'up' : 'down'}`;
        });

        window.addEventListener('beforeunload', () => {
            stopWatchGPS();
            stopSimulation();
        });
    }

    // ---------- BOOT ----------
    function init() {
        renderProtocol();
        bindEvents();
        SERVICES.loadCapabilityRegistry();
        updateStatus('Loading Map', 'warning');

        MAP.init('map', {
            onReady: () => {
                updateStatus('Map Ready', 'ok');
                startGPS();
            },
            onMapClick: ({ lat, lng }) => {
                if (!state.pickMode) return;
                setPickMode(false);
                stopWatchGPS();
                saveExactPin(lat, lng);
                endDispatch(true);
                applyUserLocation(
                    { lat, lng, acc: 5, speed: 0 },
                    { source: 'map', label: 'Selected Map Location', fly: false, scan: true }
                );
                showToast('Exact location saved from map (±5m).', 'success');
            }
        });
    }

    document.addEventListener('DOMContentLoaded', init);
})();
