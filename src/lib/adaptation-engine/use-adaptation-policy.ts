"use client";

import { useCallback, useEffect, useState } from "react";
import { ensureAnonymousSession } from "@/api/client";
import { buildAdaptationPolicy, type AdaptationPolicy, type AdaptationSignal } from "./index";
import { loadAdaptationEvents, loadAdaptationProfile, loadCaregiverCapacityAssessment } from "./persistence";

const STANDARD_POLICY = buildAdaptationPolicy({});

export function useCaregiverAdaptationPolicy() {
  const [policy, setPolicy] = useState<AdaptationPolicy>(STANDARD_POLICY);
  const [loading, setLoading] = useState(true);
  const [profileVersion, setProfileVersion] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await ensureAnonymousSession();
      const [profile, events, capacityAssessment] = await Promise.all([
        loadAdaptationProfile(),
        loadAdaptationEvents(),
        loadCaregiverCapacityAssessment().catch(() => null),
      ]);
      const signals: AdaptationSignal[] = events.flatMap((event) => {
        if (!["capacity_check_in", "burden_source_reported", "support_changed", "recovery_reported"].includes(event.event_type)) return [];
        // Capacity reports require the backend's correction/withdrawal-aware
        // assessment. If that assessment is unavailable, do not reuse raw
        // capacity events that may have been superseded or withdrawn.
        if (event.event_type === "capacity_check_in" && capacityAssessment === null) return [];
        return [{
          kind: event.event_type as AdaptationSignal["kind"],
          occurredAt: event.occurred_at,
          source: event.source,
          data: event.event_data,
        }];
      });
      setProfileVersion(profile.version);
      setPolicy(buildAdaptationPolicy({
        preferences: profile.preferences,
        signals,
        caregiverCapacityAssessment: capacityAssessment,
      }));
    } catch {
      // A failed preference read must never block care capture. Fall back to
      // the normal experience rather than inventing a high-burden state.
      setPolicy(STANDARD_POLICY);
      setProfileVersion(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onIdentityChanged = () => { void refresh(); };
    window.addEventListener("personIdChanged", onIdentityChanged);
    return () => window.removeEventListener("personIdChanged", onIdentityChanged);
  }, [refresh]);

  return { policy, loading, profileVersion, refresh };
}
