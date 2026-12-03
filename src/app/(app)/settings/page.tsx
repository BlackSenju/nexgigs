"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Combobox } from "@/components/ui/combobox";
import { StateSelect } from "@/components/ui/state-select";
import { CityInput } from "@/components/ui/city-input";
import { BackButton } from "@/components/ui/back-button";
import { createClient } from "@/lib/supabase/client";
import { ImageHeaderEditor } from "@/components/profile/image-header-editor";
import { BusinessLogo } from "@/components/profile/business-logo";
import { FounderPerksCard } from "@/components/profile/founder-perks-card";
import type { ImageKind } from "@/lib/profile-images";
import { addSkill, removeSkill, updateProfile } from "@/lib/actions/profile";
import { SERVICE_CATEGORIES, SKILL_SUGGESTIONS } from "@/lib/constants";
import {
  Shield, Plus, Loader2, X, ChevronRight,
  CheckCircle, CreditCard, DollarSign, Award, LogOut,
  User, Globe, Bell, Lock, Sparkles, HelpCircle, Compass, Building2, Ban, Trash2, Palette,
} from "lucide-react";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Notice } from "@/components/ui/notice";
import { ThemePicker } from "@/components/theme/theme-toggle";

/** What this page shows of the member's own row. Their payout id says whether payouts are set up. */
const SETTINGS_PROFILE_COLUMNS =
  "id, first_name, last_initial, avatar_url, banner_url, business_logo_url, business_banner_url, bio, city, state, neighborhood, business_name, identity_verified, background_checked, is_admin, stripe_connect_account_id";

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [settingUpPayouts, setSettingUpPayouts] = useState(false);
  const [showSkillForm, setShowSkillForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [skills, setSkills] = useState<Array<Record<string, unknown>>>([]);

  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillCategory, setNewSkillCategory] = useState("");
  const [newSkillYears, setNewSkillYears] = useState("");

  const [editBio, setEditBio] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editState, setEditState] = useState("");
  const [editNeighborhood, setEditNeighborhood] = useState("");

  const currentCategorySkills = newSkillCategory
    ? (SKILL_SUGGESTIONS[newSkillCategory] ?? []).map((s) => ({ value: s, label: s }))
    : [];

  useEffect(() => {
    async function load() {
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          setLoading(false);
          return;
        }
        const [profileRes, skillsRes] = await Promise.all([
          // The member's own row: "payouts set up" comes from a private column.
          supabase.rpc("nexgigs_my_profile").select(SETTINGS_PROFILE_COLUMNS).maybeSingle(),
          supabase.from("nexgigs_skills").select("*").eq("user_id", user.id),
        ]);
        setProfile(profileRes.data);
        setSkills(skillsRes.data ?? []);
        if (profileRes.data) {
          setEditBio(String(profileRes.data.bio ?? ""));
          setEditCity(String(profileRes.data.city ?? ""));
          setEditState(String(profileRes.data.state ?? ""));
          setEditNeighborhood(String(profileRes.data.neighborhood ?? ""));
        }
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // Which profile column each picture lives in, so the page shows the new one at once.
  const IMAGE_COLUMNS: Partial<Record<ImageKind, string>> = {
    avatar: "avatar_url", banner: "banner_url",
    business_logo: "business_logo_url", business_banner: "business_banner_url",
  };

  function handleImageChange(kind: ImageKind, url: string | null) {
    const column = IMAGE_COLUMNS[kind];
    if (column) setProfile((current) => (current ? { ...current, [column]: url } : current));
  }

  async function handleSaveProfile() {
    setSaving(true);
    await updateProfile({ bio: editBio, city: editCity, state: editState, neighborhood: editNeighborhood });
    if (profile) setProfile({ ...profile, bio: editBio, city: editCity, state: editState, neighborhood: editNeighborhood });
    setSaving(false);
  }

  async function handleAddSkill() {
    if (!newSkillName || !newSkillCategory) return;
    const result = await addSkill({ skillName: newSkillName, category: newSkillCategory, experienceYears: newSkillYears ? Number(newSkillYears) : 0 });
    if (result.skill) {
      setSkills([...skills, result.skill]);
      setNewSkillName(""); setNewSkillCategory(""); setNewSkillYears(""); setShowSkillForm(false);
    }
  }

  async function handleRemoveSkill(skillId: string) {
    await removeSkill(skillId);
    setSkills(skills.filter((s) => s.id !== skillId));
  }

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = "/";
  }

  if (loading) return <div className="max-w-lg mx-auto px-4 py-20 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-zinc-500" /></div>;
  if (!profile) return (
    <div className="max-w-lg mx-auto px-4 py-20 text-center">
      <h1 className="text-xl font-bold text-foreground">Profile Not Found</h1>
      <p className="mt-2 text-sm text-zinc-400">
        We couldn&apos;t load your profile. Try logging out and back in,
        or contact support if this keeps happening.
      </p>
      <button
        onClick={handleLogout}
        className="mt-4 text-xs text-accent-ink hover:underline"
      >
        Log out
      </button>
    </div>
  );

  return (
    <div className="max-w-lg mx-auto px-4 py-4">
      <BackButton fallbackHref="/profile/me" />
      <h1 className="text-xl font-bold text-foreground mb-6">Settings</h1>
      {notice && <Notice tone="danger" className="mb-4">{notice}</Notice>}

      {/* Photo and banner */}
      <div className="mb-6 rounded-xl bg-card border border-line p-3">
        <ImageHeaderEditor
          bannerKind="banner"
          bannerUrl={(profile.banner_url as string | null) ?? null}
          pictureKind="avatar"
          pictureUrl={(profile.avatar_url as string | null) ?? null}
          picture={<Avatar src={profile.avatar_url as string} firstName={profile.first_name as string} lastInitial={profile.last_initial as string} size="xl" />}
          onChange={handleImageChange}
        />
        <div className="mt-2 px-1">
          <h2 className="text-base font-bold text-foreground">{profile.first_name as string} {profile.last_initial as string}.</h2>
          <p className="text-xs text-zinc-400">{profile.city as string}, {profile.state as string}</p>
        </div>
      </div>

      {/* The business's own logo and banner, separate from the member's photo */}
      {Boolean(profile.business_name) && (
        <div className="mb-6 rounded-xl bg-card border border-line p-3">
          <h3 className="mb-3 px-1 text-sm font-bold text-foreground flex items-center gap-2">
            <Building2 className="w-4 h-4 text-green-400" /> {profile.business_name as string}
          </h3>
          <ImageHeaderEditor
            bannerKind="business_banner"
            bannerUrl={(profile.business_banner_url as string | null) ?? null}
            pictureKind="business_logo"
            pictureUrl={(profile.business_logo_url as string | null) ?? null}
            picture={<BusinessLogo url={profile.business_logo_url as string | null} name={profile.business_name as string} />}
            onChange={handleImageChange}
          />
          <p className="mt-2 px-1 text-xs text-zinc-400">Shown on your business page instead of your personal photo.</p>
        </div>
      )}

      {/* Business Profile Prompt — only if no business_name */}
      {!profile.business_name && (
        <div className="mb-4 p-4 rounded-xl bg-gradient-to-br from-green-500/10 to-emerald-500/10 border border-green-500/20">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-green-500/10 flex items-center justify-center flex-shrink-0">
              <Building2 className="w-5 h-5 text-green-400" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-foreground">Representing a Business?</h3>
              <p className="mt-0.5 text-xs text-zinc-400 leading-relaxed">
                Set up a company profile to unlock business tools like bulk hiring, analytics,
                talent pool, invoices, and more. Free to set up.
              </p>
              <Link href="/business/setup">
                <Button size="sm" className="mt-2 bg-green-500/20 hover:bg-green-500/30 border border-green-500/30 text-green-300">
                  <Building2 className="w-3 h-3 mr-1" /> Set Up Company Profile
                </Button>
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* AI Profile Builder */}
      <div className="p-3 rounded-xl bg-brand-orange/5 border border-brand-orange/20 mb-4 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5 text-accent-ink" /> AI Profile Builder</h3>
          <p className="text-xs text-zinc-400">Let AI write your bio and set up your profile in 60 seconds</p>
        </div>
        <Link href="/settings/ai-profile"><Button size="sm">Build</Button></Link>
      </div>

      {/* Bio & Location */}
      <FounderPerksCard />

      <div className="p-4 rounded-xl bg-card border border-line mb-4">
        <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2"><User className="w-4 h-4 text-accent-ink" /> Profile Info</h3>
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-zinc-400">Bio</label>
            <textarea value={editBio} onChange={(e) => setEditBio(e.target.value)} rows={3}
              className="w-full px-3 py-2 rounded-lg border border-line-strong bg-background text-foreground text-sm placeholder:text-zinc-500 focus:outline-none focus:border-brand-orange resize-none"
              placeholder="Tell people about your skills..." />
          </div>
          <CityInput label="City" value={editCity} onChange={setEditCity}
            onSelect={(r) => { if (r.state) setEditState(r.state); }} state={editState} />
          <div className="grid grid-cols-2 gap-3">
            <StateSelect label="State" value={editState} onChange={setEditState} />
            <Input label="Neighborhood" value={editNeighborhood} onChange={(e) => setEditNeighborhood(e.target.value)} placeholder="e.g. Bay View" />
          </div>
          <Button className="w-full" size="sm" onClick={handleSaveProfile} disabled={saving}>
            {saving ? "Saving..." : "Save Profile"}
          </Button>
        </div>
      </div>

      {/* Skills */}
      <div className="p-4 rounded-xl bg-card border border-line mb-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2"><Globe className="w-4 h-4 text-accent-ink" /> Skills ({skills.length})</h3>
          <button onClick={() => setShowSkillForm(!showSkillForm)} className="text-xs text-accent-ink hover:underline">
            {showSkillForm ? "Cancel" : <><Plus className="w-3 h-3 inline mr-0.5" /> Add</>}
          </button>
        </div>
        {showSkillForm && (
          <div className="mb-3 p-3 rounded-lg bg-zinc-900 border border-line-strong space-y-2">
            <Combobox options={SERVICE_CATEGORIES.map((c) => ({ value: c.name, label: c.name }))} value={newSkillCategory}
              onChange={(val) => { setNewSkillCategory(val); setNewSkillName(""); }} placeholder="Select category..." />
            {newSkillCategory && <Combobox options={currentCategorySkills} value={newSkillName} onChange={setNewSkillName} placeholder="Select skill..." />}
            {newSkillName && <Input label="Years" type="number" min={0} max={50} value={newSkillYears} onChange={(e) => setNewSkillYears(e.target.value)} placeholder="0" />}
            <Button size="sm" className="w-full" onClick={handleAddSkill} disabled={!newSkillName || !newSkillCategory}>Add Skill</Button>
          </div>
        )}
        {skills.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {skills.map((skill) => (
              <div key={skill.id as string} className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 border border-line-strong group">
                <span className="text-xs text-zinc-300">{skill.skill_name as string}</span>
                {Number(skill.experience_years) > 0 && <span className="text-xs text-zinc-500">{skill.experience_years as number}y</span>}
                <button onClick={() => handleRemoveSkill(skill.id as string)} className="ml-0.5 text-zinc-600 hover:text-brand-red opacity-0 group-hover:opacity-100 transition-opacity"><X className="w-3 h-3" /></button>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-zinc-500">No skills added yet.</p>}
      </div>

      {/* Verification */}
      <div className="p-4 rounded-xl bg-card border border-line mb-4">
        <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2"><Shield className="w-4 h-4 text-accent-ink" /> Verification</h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div><span className="text-sm text-zinc-300">ID Verification</span><p className="text-xs text-zinc-500">Government ID + selfie</p></div>
            {Boolean(profile.identity_verified) ? (
              <span className="text-xs text-green-400 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Verified</span>
            ) : (
              <Button variant="outline" size="sm" onClick={async () => {
                const res = await fetch("/api/verify/persona", { method: "POST" });
                const data = await res.json();
                if (data.sessionUrl) window.open(data.sessionUrl, "_blank");
              }}>Verify ID</Button>
            )}
          </div>
          <div className="flex items-center justify-between">
            <div><span className="text-sm text-zinc-300">Background Check</span><p className="text-xs text-zinc-500">Criminal + identity via Checkr</p></div>
            {Boolean(profile.background_checked) ? (
              <span className="text-xs text-green-400 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Checked</span>
            ) : <span className="text-xs text-zinc-500 px-2 py-1 rounded bg-zinc-800">Coming Soon</span>}
          </div>
        </div>
      </div>

      {/* Payment Setup */}
      <div className="p-4 rounded-xl bg-card border border-line mb-4">
        <h3 className="text-sm font-bold text-foreground mb-2 flex items-center gap-2"><CreditCard className="w-4 h-4 text-accent-ink" /> Get Paid</h3>
        <p className="text-xs text-zinc-500 mb-3">Connect your bank account or debit card to receive payments from gigs and shop sales.</p>
        {profile.stripe_connect_account_id ? (
          <div className="flex items-center justify-between">
            <span className="text-xs text-green-400 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Payments connected</span>
            <Button variant="ghost" size="sm" className="text-xs" onClick={async () => {
              const res = await fetch("/api/stripe/dashboard");
              const data = await res.json();
              if (data.url) window.location.href = data.url;
            }}>Manage</Button>
          </div>
        ) : (
          <>
            <Button size="sm" className="w-full" loading={settingUpPayouts} onClick={async () => {
              setNotice(null);
              setSettingUpPayouts(true);
              try {
                const res = await fetch("/api/stripe/connect", { method: "POST" });
                const data = await res.json();
                if (data.onboardingUrl) {
                  window.location.href = data.onboardingUrl;
                  return;
                }
                if (data.status === "active") {
                  window.location.reload();
                  return;
                }
                setNotice(typeof data.error === "string" ? data.error : "We couldn't start payout setup. Please try again.");
              } catch {
                setNotice("We couldn't start payout setup. Check your connection and try again.");
              }
              setSettingUpPayouts(false);
            }}><CreditCard className="w-3 h-3 mr-1" /> {settingUpPayouts ? "Opening Stripe" : "Set up payouts"}</Button>
          </>
        )}
        <p className="text-xs text-zinc-600 mt-2">Supports bank accounts, debit cards (Cash App, Chime, etc.). Powered by Stripe.</p>
      </div>

      {/* Appearance */}
      <div className="p-4 rounded-xl bg-card border border-line mb-4">
        <h3 className="text-sm font-bold text-foreground mb-1 flex items-center gap-2"><Palette className="w-4 h-4 text-accent-ink" /> Appearance</h3>
        <p className="text-xs text-fg-muted mb-3">Saved on this device.</p>
        <ThemePicker />
      </div>

      {/* Account Links */}
      <div className="p-4 rounded-xl bg-card border border-line mb-4">
        <h3 className="text-sm font-bold text-foreground mb-2 flex items-center gap-2"><Lock className="w-4 h-4 text-accent-ink" /> Account</h3>
        <div className="space-y-1">
          <Link href="/earnings" className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><DollarSign className="w-4 h-4" /> Earnings & Taxes</span><ChevronRight className="w-4 h-4" />
          </Link>
          <Link href="/subscription" className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><Award className="w-4 h-4" /> Subscription</span><ChevronRight className="w-4 h-4" />
          </Link>
          <Link href="/insurance" className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><Shield className="w-4 h-4" /> NexGigs Shield</span><ChevronRight className="w-4 h-4" />
          </Link>
          <Link href="/safety" className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><Bell className="w-4 h-4" /> Safety & Notifications</span><ChevronRight className="w-4 h-4" />
          </Link>
          <Link href="/settings/blocked" className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><Ban className="w-4 h-4" /> Blocked members</span><ChevronRight className="w-4 h-4" />
          </Link>
          <Link href="/settings/account" className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><Trash2 className="w-4 h-4" /> Account and data</span><ChevronRight className="w-4 h-4" />
          </Link>
          <Link href="/support" className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><HelpCircle className="w-4 h-4" /> Support</span><ChevronRight className="w-4 h-4" />
          </Link>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("nexgigs:start-tour"))}
            className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors w-full"
          >
            <span className="flex items-center gap-2"><Compass className="w-4 h-4" /> Take the Tour Again</span>
            <ChevronRight className="w-4 h-4" />
          </button>
          <Link href="/privacy" className="flex items-center justify-between py-2.5 text-sm text-zinc-400 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><CreditCard className="w-4 h-4" /> Privacy Policy</span><ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* Admin Panel — only visible to admins */}
      {Boolean(profile.is_admin) && (
        <div className="p-4 rounded-xl bg-brand-orange/5 border border-brand-orange/20 mb-4">
          <h3 className="text-sm font-bold text-accent-ink mb-2 flex items-center gap-2"><Shield className="w-4 h-4" /> Admin</h3>
          <Link href="/admin" className="flex items-center justify-between py-2.5 text-sm text-zinc-300 hover:text-foreground transition-colors">
            <span className="flex items-center gap-2"><User className="w-4 h-4" /> Admin Dashboard</span><ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      )}

      {/* Logout */}
      <Button variant="danger" className="w-full mb-8" onClick={handleLogout}>
        <LogOut className="w-4 h-4 mr-2" /> Log Out
      </Button>
    </div>
  );
}
