import { FormEvent, useEffect, useState } from 'react';
import type { UserProfile } from '../../types';

type ProfileHeaderProps = {
  profile: UserProfile;
  isOwnProfile: boolean;
  onSave: (payload: Partial<UserProfile>) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<void>;
};

export default function ProfileHeader({
  profile,
  isOwnProfile,
  onSave,
  onUploadAvatar,
}: ProfileHeaderProps) {
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(profile.fullName ?? '');
  const [headline, setHeadline] = useState(profile.headline ?? '');
  const [bio, setBio] = useState(profile.bio ?? '');
  const [location, setLocation] = useState(profile.location ?? '');
  const [websiteUrl, setWebsiteUrl] = useState(profile.websiteUrl ?? '');

  useEffect(() => {
    setFullName(profile.fullName ?? '');
    setHeadline(profile.headline ?? '');
    setBio(profile.bio ?? '');
    setLocation(profile.location ?? '');
    setWebsiteUrl(profile.websiteUrl ?? '');
  }, [profile]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSave({
      fullName,
      headline: headline || undefined,
      bio: bio || undefined,
      location: location || undefined,
      websiteUrl: websiteUrl || undefined,
    });
    setEditing(false);
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="h-16 w-16 overflow-hidden rounded-full bg-slate-200">
            {profile.avatarUrl ? (
              <img src={profile.avatarUrl} alt={profile.fullName} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-lg font-semibold text-slate-500">
                {profile.fullName?.charAt(0).toUpperCase()}
              </div>
            )}
          </div>

          <div>
            <h1 className="text-xl font-semibold text-slate-900">{profile.fullName}</h1>
            <p className="text-sm text-slate-600">{profile.headline ?? 'No headline yet'}</p>
            <p className="mt-2 text-sm text-slate-700">{profile.bio ?? 'No bio yet'}</p>
            <p className="mt-1 text-xs text-slate-500">{profile.location ?? 'Location not set'}</p>
          </div>
        </div>

        {isOwnProfile ? (
          <div className="flex items-center gap-2">
            <label className="cursor-pointer rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100">
              Upload avatar
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    void onUploadAvatar(file);
                  }
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => setEditing((value) => !value)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100"
            >
              {editing ? 'Cancel' : 'Edit profile'}
            </button>
          </div>
        ) : null}
      </div>

      {editing ? (
        <form onSubmit={submit} className="mt-4 grid gap-2">
          <input
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            placeholder="Full name"
          />
          <input
            value={headline}
            onChange={(event) => setHeadline(event.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            placeholder="Headline"
          />
          <textarea
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            className="h-24 resize-none rounded-md border border-slate-300 px-3 py-2 text-sm"
            placeholder="Bio"
          />
          <input
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            placeholder="Location"
          />
          <input
            value={websiteUrl}
            onChange={(event) => setWebsiteUrl(event.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            placeholder="Website URL"
          />
          <div>
            <button type="submit" className="rounded-md bg-brand-600 px-3 py-1.5 text-sm text-white hover:bg-brand-700">
              Save
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
