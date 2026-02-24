import { useMemo, useState } from 'react';
import { updateMatchVisibility } from '../../api/match-api';
import type { MatchVisibilitySettings } from '../../types';

type MatchSettingsProps = {
  threadId: string | null;
  settings: MatchVisibilitySettings;
  onChange: (next: MatchVisibilitySettings) => void;
};

export default function MatchSettings({ threadId, settings, onChange }: MatchSettingsProps) {
  const [saving, setSaving] = useState(false);

  const hideConstraints = useMemo(
    () => settings.redactedFields.includes('constraints'),
    [settings.redactedFields],
  );
  const hideLocation = useMemo(
    () => settings.redactedFields.includes('location_preference'),
    [settings.redactedFields],
  );

  async function save(next: MatchVisibilitySettings) {
    if (!threadId) return;

    if (next.allowPlanMatching && !settings.allowPlanMatching) {
      const confirmed = window.confirm(
        "Your plan's goal, timeline, and skill gaps will be used to find similar users. Sensitive details are always redacted.",
      );
      if (!confirmed) return;
    }

    setSaving(true);
    try {
      const updated = await updateMatchVisibility(threadId, next);
      onChange(updated);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
      <p className="font-semibold text-slate-700">Match Settings</p>

      <label className="mt-2 flex items-center gap-2 text-slate-700">
        <input
          type="checkbox"
          checked={settings.allowPlanMatching}
          disabled={!threadId || saving}
          onChange={(event) => {
            void save({
              ...settings,
              allowPlanMatching: event.target.checked,
            });
          }}
        />
        Make my plan discoverable
      </label>

      <label className="mt-2 block text-slate-700">
        Plan visibility
        <select
          value={settings.planVisibility}
          disabled={!threadId || saving}
          onChange={(event) => {
            void save({
              ...settings,
              planVisibility: event.target.value as MatchVisibilitySettings['planVisibility'],
            });
          }}
          className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-xs"
        >
          <option value="private">Private</option>
          <option value="matches_only">Matches Only</option>
          <option value="public_preview">Public Preview</option>
        </select>
      </label>

      <label className="mt-2 flex items-center gap-2 text-slate-700">
        <input
          type="checkbox"
          checked={hideConstraints}
          disabled={!threadId || saving}
          onChange={(event) => {
            const set = new Set(settings.redactedFields);
            if (event.target.checked) set.add('constraints');
            else set.delete('constraints');

            void save({
              ...settings,
              redactedFields: Array.from(set),
            });
          }}
        />
        Hide my constraints
      </label>

      <label className="mt-1 flex items-center gap-2 text-slate-700">
        <input
          type="checkbox"
          checked={hideLocation}
          disabled={!threadId || saving}
          onChange={(event) => {
            const set = new Set(settings.redactedFields);
            if (event.target.checked) set.add('location_preference');
            else set.delete('location_preference');

            void save({
              ...settings,
              redactedFields: Array.from(set),
            });
          }}
        />
        Hide my location
      </label>
    </div>
  );
}
