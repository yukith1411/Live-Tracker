/* =====================================================================
 * LIFESAVER — High-Accuracy Geolocation Module
 *
 * NOTE: Desktop and laptop browsers rarely include a dedicated hardware
 * GNSS/GPS receiver. Even with enableHighAccuracy: true, the OS location
 * service may fall back to Wi-Fi BSSID databases, cell-tower triangulation,
 * or IP geolocation centroids — commonly producing ±150–350 m uncertainty.
 * This module inspects coords.accuracy on every sample, refines the lock
 * on startup, flags coarse fixes, and preserves the last known good fix
 * so emergency responders always see the true uncertainty radius.
 * ===================================================================== */

window.LIFESAVER_GEO = (() => {
    const HIGH_PRECISION_MAX_M = 50;
    const APPROX_MAX_M = 150;
    const REFINE_WINDOW_MS = 12000; // Collect samples for up to 12s (within 10–15s window)

    const WATCH_OPTIONS = {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
    };

    const ERROR_CODES = {
        1: { code: 'PERMISSION_DENIED', message: 'Location permission denied. Enable location access in browser/OS settings.' },
        2: { code: 'POSITION_UNAVAILABLE', message: 'Position unavailable. Move near a window or check OS Location Services.' },
        3: { code: 'TIMEOUT', message: 'GPS fix timed out (15s). Retrying or check OS Location Services.' }
    };

    let watchId = null;
    let refineTimer = null;
    let phase = 'idle'; // 'idle' | 'refining' | 'locked' | 'approx' | 'fallback' | 'error'
    let bestRefiningFix = null;
    let lastGoodFix = null; // Last fix with accuracy <= APPROX_MAX_M
    let lastRawFix = null;
    let sampleCount = 0;

    let callbacks = {
        onUpdate: null,
        onError: null,
        onStateChange: null
    };

    function classifyAccuracy(accuracyM) {
        if (accuracyM <= HIGH_PRECISION_MAX_M) {
            return { id: 'high', label: 'GPS / High Precision', color: 'green' };
        }
        if (accuracyM <= APPROX_MAX_M) {
            return { id: 'approx', label: 'Approximate', color: 'amber' };
        }
        return { id: 'low', label: 'Low Accuracy / Fallback', color: 'red' };
    }

    function formatFixTime(ts) {
        try {
            return new Date(ts).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });
        } catch {
            return '';
        }
    }

    function getFixAgeSeconds(fix) {
        if (!fix || !fix.timestamp) return 0;
        return Math.max(0, Math.round((Date.now() - fix.timestamp) / 1000));
    }

    function buildSample(position) {
        const c = position.coords;
        const ts = position.timestamp || Date.now();
        return {
            lat: c.latitude,
            lng: c.longitude,
            acc: Number.isFinite(c.accuracy) ? c.accuracy : 9999,
            altitudeAccuracy: Number.isFinite(c.altitudeAccuracy) ? c.altitudeAccuracy : null,
            speed: Number.isFinite(c.speed) ? c.speed : 0,
            timestamp: ts,
            formattedTime: formatFixTime(ts),
            tier: classifyAccuracy(Number.isFinite(c.accuracy) ? c.accuracy : 9999)
        };
    }

    function clearRefineTimer() {
        if (refineTimer !== null) {
            clearTimeout(refineTimer);
            refineTimer = null;
        }
    }

    function emitState(extra = {}) {
        if (typeof callbacks.onStateChange === 'function') {
            callbacks.onStateChange({
                phase,
                sampleCount,
                bestAccuracy: bestRefiningFix ? bestRefiningFix.acc : null,
                lastGoodFixAgeSec: lastGoodFix ? getFixAgeSeconds(lastGoodFix) : null,
                ...extra
            });
        }
    }

    function emitUpdate(fix, meta = {}) {
        if (typeof callbacks.onUpdate === 'function') {
            callbacks.onUpdate(fix, {
                phase,
                sampleCount,
                isLocked: phase === 'locked',
                fallbackActive: phase === 'fallback',
                rejectedCoarse: Boolean(meta.rejectedCoarse),
                coarseFix: meta.coarseFix || null,
                lastGoodFixAgeSec: lastGoodFix ? getFixAgeSeconds(lastGoodFix) : 0,
                fallbackMessage:
                    phase === 'fallback'
                        ? 'Using network/IP fallback — move near window or enable OS Location Services'
                        : ''
            });
        }
    }

    function finishRefiningWindow() {
        clearRefineTimer();
        if (phase !== 'refining') return;

        if (bestRefiningFix) {
            if (bestRefiningFix.acc <= HIGH_PRECISION_MAX_M) {
                phase = 'locked';
                emitState();
                emitUpdate(bestRefiningFix);
            } else if (bestRefiningFix.acc <= APPROX_MAX_M) {
                phase = 'approx';
                emitState();
                emitUpdate(bestRefiningFix);
            } else {
                phase = 'fallback';
                emitState();
                // Keep lastGoodFix if one exists; otherwise emit the best coarse sample flagged red
                if (lastGoodFix) {
                    emitUpdate(lastGoodFix, { rejectedCoarse: true, coarseFix: bestRefiningFix });
                } else {
                    emitUpdate(bestRefiningFix, { rejectedCoarse: false });
                }
            }
        } else {
            phase = 'fallback';
            emitState();
        }
    }

    function handlePosition(position) {
        const sample = buildSample(position);
        lastRawFix = sample;
        sampleCount += 1;

        if (sample.acc <= APPROX_MAX_M) {
            lastGoodFix = sample;
        }

        // During the startup/refresh refining window, keep only the tightest fix
        if (phase === 'refining') {
            if (!bestRefiningFix || sample.acc < bestRefiningFix.acc) {
                bestRefiningFix = sample;
            }

            emitState();

            // Immediately lock as soon as true high-precision GPS arrives
            if (sample.acc <= HIGH_PRECISION_MAX_M) {
                clearRefineTimer();
                phase = 'locked';
                emitState();
                emitUpdate(sample);
                return;
            }

            // Show interim approximate/coarse reading while continuing to refine
            emitUpdate(bestRefiningFix, {
                rejectedCoarse: bestRefiningFix.acc > APPROX_MAX_M && Boolean(lastGoodFix) && lastGoodFix !== bestRefiningFix,
                coarseFix: sample.acc > APPROX_MAX_M ? sample : null
            });
            return;
        }

        // Post-refining steady tracking
        if (sample.acc <= HIGH_PRECISION_MAX_M) {
            phase = 'locked';
            bestRefiningFix = sample;
            emitState();
            emitUpdate(sample);
        } else if (sample.acc <= APPROX_MAX_M) {
            phase = 'approx';
            bestRefiningFix = sample;
            emitState();
            emitUpdate(sample);
        } else {
            // Coarse fix (> 150 m): flag as Low Accuracy / Fallback instead of snapping pin
            phase = 'fallback';
            emitState();
            if (lastGoodFix) {
                emitUpdate(lastGoodFix, { rejectedCoarse: true, coarseFix: sample });
            } else {
                emitUpdate(sample, { rejectedCoarse: false });
            }
        }
    }

    function handleError(error) {
        const info = ERROR_CODES[error?.code] || {
            code: 'UNKNOWN_ERROR',
            message: error?.message || 'Unable to acquire device location.'
        };
        console.error(`[LIFESAVER_GEO] ${info.code} (code=${error?.code}): ${info.message}`);

        // Do not wipe a locked/good fix on a transient timeout
        if (lastGoodFix && error?.code === 3) {
            emitState({ lastError: info });
            return;
        }

        if (!lastRawFix) {
            clearRefineTimer();
            phase = 'error';
            emitState({ lastError: info });
        }

        if (typeof callbacks.onError === 'function') {
            callbacks.onError({
                code: error?.code || 0,
                codeName: info.code,
                message: info.message
            });
        }
    }

    function stop() {
        clearRefineTimer();
        if (watchId !== null && navigator.geolocation) {
            navigator.geolocation.clearWatch(watchId);
            watchId = null;
        }
    }

    function start(nextCallbacks = {}, { resetBest = true } = {}) {
        callbacks = { ...callbacks, ...nextCallbacks };
        stop();

        if (!navigator.geolocation) {
            phase = 'error';
            emitState();
            if (typeof callbacks.onError === 'function') {
                callbacks.onError({
                    code: 0,
                    codeName: 'UNSUPPORTED',
                    message: 'Geolocation is not supported in this browser.'
                });
            }
            return false;
        }

        phase = 'refining';
        sampleCount = 0;
        if (resetBest) {
            bestRefiningFix = null;
        }
        emitState();

        refineTimer = setTimeout(finishRefiningWindow, REFINE_WINDOW_MS);
        watchId = navigator.geolocation.watchPosition(handlePosition, handleError, WATCH_OPTIONS);
        return true;
    }

    function forceRefresh(nextCallbacks = {}) {
        return start(nextCallbacks, { resetBest: true });
    }

    return {
        HIGH_PRECISION_MAX_M,
        APPROX_MAX_M,
        REFINE_WINDOW_MS,
        classifyAccuracy,
        getFixAgeSeconds,
        start,
        forceRefresh,
        stop,
        getState: () => ({
            phase,
            sampleCount,
            lastGoodFix,
            lastRawFix,
            lastGoodFixAgeSec: lastGoodFix ? getFixAgeSeconds(lastGoodFix) : null
        })
    };
})();
