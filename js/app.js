/* =====================================================================
 * LIFESAVER — Main Application Controller
 * ===================================================================== */

(() => {
    const CONFIG = window.LIFESAVER_CONFIG;
    const SERVICES = window.LIFESAVER_SERVICES;
    const GEO = window.LIFESAVER_GEO;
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
        geoTierBadge: document.getElementById('geoTierBadge'),
        geoTimestamp: document.getElementById('geoTimestamp'),
        geoAltAcc: document.getElementById('geoAltAcc'),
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

    function updateLocationUI(meta = {}) {
        if (!state.userLocation) return;
        const { lat, lng, acc, altitudeAccuracy, formattedTime, tier } = state.userLocation;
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
        dom.accBadge.classList.remove('high', 'approx', 'low');

        const activeTier = tier || GEO.classifyAccuracy(acc || 0);
        dom.accBadge.classList.add(activeTier.id);
        dom.accBadge.style.background = '';
        dom.accBadge.style.color = '';

        // Update telemetry tier badge
        dom.geoTierBadge.classList.remove('refining', 'high', 'approx', 'low');
        if (meta.phase === 'refining') {
            dom.geoTierBadge.classList.add('refining');
            dom.geoTierBadge.textContent = `Refining Lock (${meta.sampleCount || 0})`;
        } else if (meta.rejectedCoarse) {
            dom.geoTierBadge.classList.add('low');
            dom.geoTierBadge.textContent = `Kept Good Fix (${meta.lastGoodFixAgeSec || 0}s old)`;
        } else if (meta.isLocked) {
            dom.geoTierBadge.classList.add('high');
            dom.geoTierBadge.textContent = 'Locked • GPS / High Precision';
        } else {
            dom.geoTierBadge.classList.add(activeTier.id);
            dom.geoTierBadge.textContent = activeTier.label;
        }

        // Timestamp / age
        if (meta.rejectedCoarse) {
            dom.geoTimestamp.textContent = `Last good: ${formattedTime || '--'} (${meta.lastGoodFixAgeSec || 0}s ago)`;
        } else {
            dom.geoTimestamp.textContent = formattedTime ? `Updated ${formattedTime}` : '';
        }

        // altitudeAccuracy if present
        if (Number.isFinite(altitudeAccuracy)) {
            dom.geoAltAcc.textContent = `Alt ±${Math.round(altitudeAccuracy)}m`;
            dom.geoAltAcc.classList.remove('hidden');
        } else {
            dom.geoAltAcc.classList.add('hidden');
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

        SERVICES.logEvent('location_update', {
            source,
            emergencyType: state.emergencyType,
            lat: loc.lat,
            lng: loc.lng,
            accuracyM: loc.acc
        });
    }

    function startGPS(preferSavedPin = true) {
        stopWatchGPS();
        updateStatus('Refining Lock', 'warning');
        dom.geoTierBadge.classList.remove('high', 'approx', 'low');
        dom.geoTierBadge.classList.add('refining');
        dom.geoTierBadge.textContent = 'Refining Lock';
        dom.geoTimestamp.textContent = 'Acquiring samples...';

        let hasAppliedInitial = false;

        GEO.start(
            {
                onStateChange: (geoState) => {
                    if (state.locationSource !== 'gps' && hasAppliedInitial) return;

                    if (geoState.phase === 'refining') {
                        updateStatus('Refining Lock', 'warning');
                        dom.geoTierBadge.classList.remove('high', 'approx', 'low');
                        dom.geoTierBadge.classList.add('refining');
                        dom.geoTierBadge.textContent = `Refining Lock (${geoState.sampleCount})`;
                    } else if (geoState.phase === 'locked') {
                        updateStatus('GPS Locked', 'ok');
                    } else if (geoState.phase === 'approx') {
                        updateStatus('Approximate GPS', 'warning');
                    } else if (geoState.phase === 'fallback') {
                        updateStatus('Low Accuracy', 'error');
                        dom.gpsFallbackMessage.textContent =
                            'Using network/IP fallback — move near window or enable OS Location Services';
                        dom.gpsFallbackBanner.classList.remove('hidden');
                    }
                },
                onUpdate: (fix, meta) => {
                    if (state.locationSource !== 'gps' && hasAppliedInitial) return;

                    // On initial load only, if hardware GPS is stuck in network/IP fallback (>150m)
                    // and the user previously dragged an exact pin within 2 km, offer/restore it.
                    if (preferSavedPin && !hasAppliedInitial && fix.acc > GEO.APPROX_MAX_M) {
                        const saved = loadSavedPin();
                        if (saved && SERVICES.getDistanceKm(saved.lat, saved.lng, fix.lat, fix.lng) <= 2) {
                            hasAppliedInitial = true;
                            stopWatchGPS();
                            applyUserLocation(
                                {
                                    lat: saved.lat,
                                    lng: saved.lng,
                                    acc: 5,
                                    altitudeAccuracy: null,
                                    speed: 0,
                                    timestamp: saved.savedAt || Date.now(),
                                    formattedTime: new Date(saved.savedAt || Date.now()).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        second: '2-digit'
                                    }),
                                    tier: GEO.classifyAccuracy(5)
                                },
                                { source: 'map', label: 'Saved Exact Pin', fly: true, scan: true }
                            );
                            showToast('Restored your saved exact pin (network/IP fallback detected).', 'info', 4500);
                            return;
                        }
                    }

                    // Show/hide the clear network/IP fallback banner
                    if (meta.fallbackActive) {
                        dom.gpsFallbackMessage.textContent =
                            'Using network/IP fallback — move near window or enable OS Location Services';
                        dom.gpsFallbackBanner.classList.remove('hidden');
                    } else if (fix.acc <= GEO.APPROX_MAX_M) {
                        dom.gpsFallbackBanner.classList.add('hidden');
                    }

                    // First fix: center map & scan hospitals immediately
                    if (!hasAppliedInitial) {
                        hasAppliedInitial = true;
                        state.userLocation = fix;
                        state.locationSource = 'gps';
                        state.locationLabel = 'Your Current Position';
                        updateLocationUI(meta);
                        MAP.setUserMarker(fix, fix.tier.label, handleUserPinDrag);
                        refreshAreaName(fix.lat, fix.lng);
                        MAP.flyToLocation(fix.lat, fix.lng, fix.acc <= GEO.HIGH_PRECISION_MAX_M ? 16 : 15);
                        scanNearbyHospitals();

                        if (meta.isLocked) {
                            showToast(`GPS / High Precision locked (±${Math.round(fix.acc)}m).`, 'success');
                        } else if (fix.acc <= GEO.APPROX_MAX_M) {
                            showToast(`Approximate fix (±${Math.round(fix.acc)}m) — refining lock...`, 'info', 4000);
                        } else {
                            showToast(
                                `Low Accuracy / Fallback (±${Math.round(fix.acc)}m) — drag pin or move near window.`,
                                'info',
                                5500
                            );
                        }
                    } else {
                        state.userLocation = fix;
                        updateLocationUI(meta);

                        if (meta.rejectedCoarse) {
                            // Do NOT snap the emergency marker to a coarse (>150m) fix;
                            // keep lastGoodFix on screen and show its age.
                            MAP.setUserMarker(
                                fix,
                                `Last Good Fix (${meta.lastGoodFixAgeSec}s ago)`,
                                handleUserPinDrag
                            );
                            showToast(
                                `Rejected coarse fix (±${Math.round(meta.coarseFix?.acc || 0)}m). Keeping last good fix (${meta.lastGoodFixAgeSec}s old).`,
                                'info',
                                4200
                            );
                        } else {
                            MAP.setUserMarker(fix, fix.tier.label, handleUserPinDrag);
                            refreshAreaName(fix.lat, fix.lng);
                        }
                    }

                    if (state.navigationActive && state.currentRoute && !meta.rejectedCoarse) {
                        updateLiveProgress(state.liveTrackingActive);
                    }
                },
                onError: (err) => {
                    updateStatus('GPS Error', 'error');
                    dom.gpsFallbackMessage.textContent = err.message;
                    dom.gpsFallbackBanner.classList.remove('hidden');
                    if (!state.userLocation) {
                        dom.locationDisplay.textContent = 'Location not set';
                        dom.geoTierBadge.classList.remove('refining', 'high', 'approx');
                        dom.geoTierBadge.classList.add('low');
                        dom.geoTierBadge.textContent = err.codeName;
                    }
                    showToast(`${err.codeName}: ${err.message}`, 'error', 5000);
                }
            },
            { resetBest: true }
        );
    }

    function stopWatchGPS() {
        GEO.stop();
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
                <p>Scanning all hospitals & clinics within ${state.searchRangeKm} km${state.searchRangeKm >= 50 ? ' (wide area, may take a few seconds)' : ''}...</p>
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

            SERVICES.logEvent('hospital_scan', {
                emergencyType: state.emergencyType,
                lat: state.userLocation.lat,
                lng: state.userLocation.lng,
                accuracyM: state.userLocation.acc,
                searchRangeKm: state.searchRangeKm,
                resultCount: hospitals.length
            });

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

        // Always sort strictly in ascending order by distance (closest km first)
        list = [...list].sort((a, b) => a.distance - b.distance);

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

            SERVICES.logEvent('dispatch_route', {
                emergencyType: state.emergencyType,
                lat: state.userLocation.lat,
                lng: state.userLocation.lng,
                accuracyM: state.userLocation.acc,
                searchRangeKm: state.searchRangeKm,
                hospitalName: hospital.name,
                hospitalDistanceKm: hospital.distance,
                routeDistanceKm: parseFloat(distKm),
                routeEtaMin: etaMin
            });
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
        dom.refreshGpsBtn.addEventListener('click', () => {
            state.locationSource = 'gps';
            startGPS(false);
        });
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

        // Map style & UI theme switcher (Street / Light / Dark)
        document.querySelectorAll('.style-btn[data-style]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const selected = btn.dataset.style;
                document.querySelectorAll('.style-btn[data-style]').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                document.body.dataset.theme = selected;
                MAP.setBaseStyle(selected);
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
