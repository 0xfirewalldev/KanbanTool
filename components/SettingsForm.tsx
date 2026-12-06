"use client";

import { useState, useTransition, useRef } from "react";
import { useRouter } from "next/navigation";
import { updateProfile } from "@/app/actions/profile";
import { logout } from "@/app/actions/auth";
import { useToast } from "@/components/ui/toast";
import { User, LayoutGrid, Check, Upload } from "lucide-react";

interface Profile {
  id: string;
  email: string;
  name: string | null;
  bio: string | null;
  avatarUrl: string | null;
}

interface SettingsFormProps {
  profile: Profile;
}

const AVATAR_PRESETS = [
  {
    name: "Neon Sphere",
    url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=150&auto=format&fit=crop&q=80",
  },
  {
    name: "Holographic Orb",
    url: "https://images.unsplash.com/photo-1620641788421-7a1c342ea42e?w=150&auto=format&fit=crop&q=80",
  },
  {
    name: "Cosmic Swirl",
    url: "https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?w=150&auto=format&fit=crop&q=80",
  },
  {
    name: "Glass Prism",
    url: "https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=150&auto=format&fit=crop&q=80",
  },
  {
    name: "Geometric Grid",
    url: "https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=150&auto=format&fit=crop&q=80",
  },
  {
    name: "Cyber Grid",
    url: "https://images.unsplash.com/photo-1550684848-fac1c5b4e853?w=150&auto=format&fit=crop&q=80",
  },
];

export default function SettingsForm({ profile }: SettingsFormProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [name, setName] = useState(profile.name || "");
  const [bio, setBio] = useState(profile.bio || "");
  const [selectedAvatar, setSelectedAvatar] = useState(profile.avatarUrl || "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPendingLogout, startLogoutTransition] = useTransition();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Limit file size to 1MB to avoid overly large database fields
    if (file.size > 1024 * 1024) {
      toast({
        title: "File Too Large",
        message: "Please choose an image smaller than 1MB.",
        type: "error",
      });
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const base64String = reader.result as string;
      setSelectedAvatar(base64String);
    };
    reader.readAsDataURL(file);
  };

  const displayName = profile.name || profile.email.split("@")[0];
  const initials =
    displayName
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "US";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      await updateProfile({
        name: name.trim() || undefined, // fallback to undefined if empty
        bio: bio.trim() || null,
        avatarUrl: selectedAvatar || null,
      });

      toast({
        title: "Profile Updated",
        message: "Your profile details have been saved successfully.",
        type: "success",
      });

      router.refresh();
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : "An error occurred while updating your profile.";
      toast({
        title: "Update Failed",
        message,
        type: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-6 border-b border-zinc-200/70 pb-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
          Account
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950">
          Settings
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Your name, bio and avatar across every workspace.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        {/* Left Side: Avatar Customizer / Card Preview */}
        <div className="flex flex-col items-center">
          <div className="w-full rounded-xl border border-zinc-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(16,16,24,0.04)] flex flex-col items-center text-center">
            <h3 className="mb-6 w-full text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              Avatar
            </h3>

            {/* Live Avatar Preview */}
            <div className="relative mb-4 group cursor-pointer">
              {selectedAvatar ? (
                <img
                  src={selectedAvatar}
                  alt={name || "User Avatar"}
                  referrerPolicy="no-referrer"
                  className="size-32 rounded-full border-2 border-white object-cover shadow-md ring-2 ring-brand/20"
                />
              ) : (
                <div
                  className="flex size-32 items-center justify-center rounded-full border-2 border-white bg-brand text-3xl font-semibold text-white shadow-md ring-2 ring-brand/20"
                >
                  {initials}
                </div>
              )}
            </div>

            <h4 className="max-w-full truncate text-base font-semibold text-zinc-900">
              {name || displayName}
            </h4>
            <p className="text-xs text-zinc-400 mt-1 truncate max-w-full">
              {profile.email}
            </p>

            {bio && (
              <div className="mt-4 pt-4 border-t border-zinc-100 w-full text-left">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                  About
                </span>
                <p className="text-xs text-zinc-600 leading-relaxed break-words">
                  {bio}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Settings Fields & Avatar Preset Selector */}
        <div className="lg:col-span-2">
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Card wrapper */}
            <div className="rounded-xl border border-zinc-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(16,16,24,0.04)] space-y-6">
              {/* Profile Details section */}
              <div>
                <h3 className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                  <User className="w-4 h-4 text-zinc-500" />
                  <span>Profile details</span>
                </h3>

                <div className="space-y-4">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="settings-name"
                      className="text-xs font-semibold text-zinc-700"
                    >
                      Display Name
                    </label>
                    <input
                      id="settings-name"
                      type="text"
                      placeholder="e.g. Alex Rivera"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="h-10 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-brand focus:ring-1 focus:ring-brand/25 focus:outline-hidden transition-all"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="settings-bio"
                      className="text-xs font-semibold text-zinc-700"
                    >
                      Bio
                    </label>
                    <textarea
                      id="settings-bio"
                      rows={4}
                      placeholder="A short line about what you work on and how you like to collaborate."
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-brand focus:ring-1 focus:ring-brand/25 focus:outline-hidden transition-all resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* Avatar Presets Selection */}
              <div className="pt-6 border-t border-zinc-100">
                <h3 className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                  <LayoutGrid className="w-4 h-4 text-zinc-500" />
                  <span>Avatar presets</span>
                </h3>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                  {AVATAR_PRESETS.map((preset) => {
                    const isSelected = selectedAvatar === preset.url;
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => {
                          setSelectedAvatar(isSelected ? "" : preset.url);
                          if (fileInputRef.current) fileInputRef.current.value = ""; // Clear file upload when preset is selected
                        }}
                        className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-all cursor-pointer group ${
                          isSelected
                            ? "border-brand ring-2 ring-brand/20 scale-95"
                            : "border-zinc-200 hover:border-zinc-400 hover:scale-[1.02]"
                        }`}
                        title={preset.name}
                      >
                        <img
                          src={preset.url}
                          alt={preset.name}
                          className="w-full h-full object-cover transition-transform group-hover:scale-105"
                        />
                        {isSelected && (
                          <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/35 backdrop-blur-xs">
                            <div className="rounded-full bg-white p-1 text-brand shadow-md">
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </div>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Avatar Upload Field */}
                <div className="mt-6 flex flex-col gap-1.5 border-t border-zinc-100 pt-4">
                  <span className="text-xs font-semibold text-zinc-700">
                    Or upload a custom image
                  </span>
                  <div className="flex items-center gap-3">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 hover:text-zinc-950"
                    >
                      <Upload className="size-3.5" />
                      Choose image
                    </button>

                    {selectedAvatar && selectedAvatar.startsWith("data:") && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAvatar(profile.avatarUrl || "");
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        className="px-4 py-2 border border-red-200 rounded-lg text-xs font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        Reset Upload
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    Supports JPG, PNG, or WebP up to 1MB.
                  </p>
                </div>
              </div>

              {/* Form Buttons */}
              <div className="pt-6 border-t border-zinc-100 flex items-center justify-between gap-3">
                {/* Logout on the left */}
                <button
                  type="button"
                  disabled={isPendingLogout}
                  onClick={() => startLogoutTransition(() => logout())}
                  className="px-4 py-2 border border-red-200 rounded-lg text-xs font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isPendingLogout ? "Logging out..." : "Log out"}
                </button>

                {/* Reset + Save on the right */}
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setName(profile.name || "");
                      setBio(profile.bio || "");
                      setSelectedAvatar(profile.avatarUrl || "");
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="px-4 py-2 border border-zinc-200 rounded-lg text-xs font-semibold text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50 transition-colors cursor-pointer"
                  >
                    Reset
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="cursor-pointer rounded-lg bg-brand px-5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-brand-ink disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSubmitting ? "Saving..." : "Save changes"}
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
