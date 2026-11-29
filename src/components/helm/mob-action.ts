import { toast } from "sonner";
import { unlockAlarmAudio } from "@/lib/alarm";
import { useHelm } from "@/store/helm";

/**
 * Mark man overboard at the boat. The spot is only as good as the fix: a saved, hand-placed or
 * stale position is still marked (better than nothing) but the crew is told to check it.
 */
export function markMob(): boolean {
  unlockAlarmAudio();
  const s = useHelm.getState();
  if (s.mob) return true;
  s.setSteerBig(false);
  if (!s.dropMob()) {
    toast("Need a GPS fix before MOB.");
    return false;
  }
  const b = s.boat;
  const ageS = b ? Math.round((Date.now() - b.at) / 1000) : 0;
  if (b && (b.source === "last" || b.source === "placed" || ageS > 30)) {
    toast.warning(
      b.source === "placed"
        ? "Marked at the boat placed by hand, not a GPS fix. Note your real position."
        : `Marked at a GPS fix ${ageS > 90 ? `${Math.round(ageS / 60)} min` : `${ageS} s`} old. The spot may be out.`,
      { duration: 15_000 },
    );
  }
  return true;
}
