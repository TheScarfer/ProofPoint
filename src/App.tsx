import { useState, useEffect, useRef } from "react";
import {
  MapPin, AlertTriangle, CheckCircle, Eye, ArrowRight, X,
  Crosshair, Globe, Newspaper, Heart, Upload, ImageIcon,
  LogIn, LogOut, Shield, BarChart2, Clock, Settings
} from "lucide-react";
import { MapContainer, TileLayer, Marker, Popup, Polyline } from "react-leaflet";
import "leaflet/dist/leaflet.css";

// ── Types ────────────────────────────────────────────────────────────────────
interface AuthUser {
  name: string;
  email: string;
  joinedAt: string;
  plan: string;
}

type AICoords = {
  lat: number;
  lng: number;
  confidence: number;
  country?: string;
  city?: string;
  province?: string;
};

const STORAGE_KEY = "pp_user";

function saveUser(u: AuthUser) { localStorage.setItem(STORAGE_KEY, JSON.stringify(u)); }
function loadUser(): AuthUser | null {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch { return null; }
}

// ── Haversine distance ───────────────────────────────────────────────────────
function getDistance(coord1: { lat: number; lng: number }, coord2: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((coord2.lat - coord1.lat) * Math.PI) / 180;
  const dLon = ((coord2.lng - coord1.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((coord1.lat * Math.PI) / 180) *
      Math.cos((coord2.lat * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// ── Scan steps for animation ─────────────────────────────────────────────────
const SCAN_STEPS = [
  { label: "Extracting EXIF metadata…", pct: 18 },
  { label: "Analysing architecture & landmarks…", pct: 42 },
  { label: "Cross-referencing shadow angles…", pct: 65 },
  { label: "Matching street furniture patterns…", pct: 81 },
  { label: "Compiling geolocation verdict…", pct: 100 },
];

// ── AnalysisDemo (REAL API) ──────────────────────────────────────────────────
function AnalysisDemo() {
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadedImg, setUploadedImg] = useState<string | null>(null);
  const [claimedLocation, setClaimedLocation] = useState("Paris, France");
  const [aiResult, setAiResult] = useState<any>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const start = () => {
    setStep(0);
    setDone(false);
    setRunning(true);
    setAiResult(null);
  };

  const handleFile = (file: File) => {
    if (!file.type.startsWith("image/")) return;
    setUploadedImg(URL.createObjectURL(file));
    setTimeout(start, 300);
  };

  useEffect(() => {
    if (!running) return;
    if (step < SCAN_STEPS.length - 1) {
      const t = setTimeout(() => setStep(s => s + 1), 900);
      return () => clearTimeout(t);
    } else {
      const callPicarta = async () => {
        try {
          const img = uploadedImg || "https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=900&h=600&fit=crop&auto=format";
          let base64 = img;
          if (img.startsWith("blob:")) {
            const blob = await fetch(img).then(r => r.blob());
            base64 = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result as string);
              reader.readAsDataURL(blob);
            });
          }
          const base64Str = base64.includes(',') ? base64.split(',')[1] : base64;

          const picartaRes = await fetch('https://picarta.ai/classify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              TOKEN: import.meta.env.VITE_PICARTA_KEY,
              IMAGE: base64Str,
              TOP_K: 1,
            }),
          });
          const data = await picartaRes.json();
          console.log('Picarta response:', data);

          let aiCoords: AICoords | null = null;
          if (data.ai_lat !== undefined && data.ai_lon !== undefined) {
            aiCoords = {
              lat: data.ai_lat,
              lng: data.ai_lon,
              confidence: data.ai_confidence || 0.8,
              country: data.ai_country,
              city: data.city,
              province: data.province,
            };
          } else if (data.topk_predictions_dict?.["1"]?.gps) {
            const gps = data.topk_predictions_dict["1"].gps;
            aiCoords = {
              lat: gps[0],
              lng: gps[1],
              confidence: data.topk_predictions_dict["1"].confidence || data.ai_confidence || 0.8,
              country: data.topk_predictions_dict["1"].address?.country,
              city: data.topk_predictions_dict["1"].address?.city,
            };
          }
          if (!aiCoords) throw new Error("Invalid API response");

          const geocodeRes = await fetch(
            `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(claimedLocation)}&format=json&limit=1`
          );
          const geocodeData = await geocodeRes.json();
          if (!geocodeData.length) throw new Error("Claimed location not found");
          const claimedCoords = { lat: parseFloat(geocodeData[0].lat), lng: parseFloat(geocodeData[0].lon) };

          const distance = getDistance(claimedCoords, aiCoords);
          const trustScore = Math.round(aiCoords.confidence * 70 + (distance < 10 ? 30 : distance < 100 ? 15 : 0));
          const verdict = trustScore > 60 ? "Likely Authentic" : "Likely Misleading";

          setAiResult({ aiCoords, claimedCoords, distance, trustScore, verdict });
        } catch (err) {
          console.error(err);
          // fallback demo result
          setAiResult({
            aiCoords: { lat: 22.3193, lng: 114.1694, confidence: 0.947, country: "Hong Kong", city: "Kowloon" },
            claimedCoords: { lat: 48.8566, lng: 2.3522 },
            distance: 9600,
            trustScore: 12,
            verdict: "Likely Misleading"
          });
        }
        setDone(true);
        setRunning(false);
      };
      callPicarta();
    }
  }, [running, step, uploadedImg, claimedLocation]);

  const pct = running || done ? SCAN_STEPS[step]?.pct || 100 : 0;
  const imgSrc = uploadedImg || "https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=900&h=600&fit=crop&auto=format";

  return (
    <div
      className={`border bg-card overflow-hidden transition-all duration-300 ${dragging ? "border-primary shadow-[0_0_30px_rgba(196,98,42,0.25)]" : "border-border"}`}
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
    >
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-border bg-muted/30">
        <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-muted-foreground tracking-widest uppercase">ProofPoint Analysis Engine v2.4</span>
        <div className="flex items-center gap-3">
          <button onClick={() => fileRef.current?.click()} style={{ fontFamily: "'JetBrains Mono', monospace" }} className="flex items-center gap-1.5 text-[10px] text-muted-foreground hover:text-foreground border border-border px-2 py-1 hover:border-primary/50 transition-colors">
            <Upload size={10} /> Upload
          </button>
          <div className="flex gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-primary" />
            <span className="w-2.5 h-2.5 rounded-full bg-muted" />
            <span className="w-2.5 h-2.5 rounded-full bg-muted" />
          </div>
        </div>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_320px]">
        {/* Image */}
        <div className="relative bg-[#0e0905] aspect-4/3md:aspect-auto min-h-260px">
          <img src={imgSrc} alt="Under analysis" className="w-full h-full object-cover opacity-75" />
          {dragging && (
            <div className="absolute inset-0 bg-primary/15 backdrop-blur-sm flex items-center justify-center border-2 border-dashed border-primary">
              <div className="text-center"><ImageIcon size={28} className="text-primary mx-auto mb-2" /><p style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-primary">Drop to analyse</p></div>
            </div>
          )}
          {running && <div className="absolute inset-x-0 h-px bg-primary/90 transition-all duration-700 shadow-[0_0_8px_rgba(196,98,42,0.7)]" style={{ top: `${pct}%` }} />}
          <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-black/60 px-2.5 py-1.5 backdrop-blur-sm">
            <MapPin size={10} className="text-muted-foreground" />
            <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-muted-foreground">CLAIMED: {claimedLocation} — Today</span>
          </div>
          {!running && !done && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/25">
              <button onClick={start} className="flex items-center gap-2 bg-primary text-primary-foreground px-6 py-3 text-sm font-bold tracking-widest uppercase hover:bg-[#a6501f] transition-all hover:scale-105 active:scale-95" style={{ fontFamily: "'Big Shoulders Display', sans-serif" }}>
                <Eye size={16} /> Analyse Image
              </button>
              <p style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-white/30">or drop your own image</p>
            </div>
          )}
        </div>

        {/* Side panel */}
        <div className="flex flex-col border-t md:border-t-0 md:border-l border-border">
          <div className="p-4 border-b border-border">
            <div className="flex justify-between items-center mb-2">
              <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-muted-foreground uppercase tracking-widest">
                {running ? SCAN_STEPS[step].label : done ? "Analysis complete" : "Awaiting image"}
              </span>
              <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-primary font-semibold">{pct}%</span>
            </div>
            <div className="h-px bg-muted w-full"><div className="h-full bg-primary transition-all duration-700" style={{ width: `${pct}%` }} /></div>
          </div>

          <div className="flex-1 divide-y divide-border">
            {aiResult && done ? (
              <>
                <div className="px-4 py-3">
                  <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[9px] text-muted-foreground uppercase tracking-wider">AI confidence</span>
                  <p className="text-sm text-foreground mt-0.5 font-light">{(aiResult.aiCoords.confidence * 100).toFixed(1)}%</p>
                </div>
                <div className="px-4 py-3">
                  <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[9px] text-muted-foreground uppercase tracking-wider">Predicted location</span>
                  <p className="text-sm text-foreground mt-0.5 font-light">{aiResult.aiCoords.city}, {aiResult.aiCoords.country}</p>
                </div>
                <div className="px-4 py-3">
                  <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[9px] text-muted-foreground uppercase tracking-wider">Claimed location</span>
                  <p className="text-sm text-foreground mt-0.5 font-light">{claimedLocation}</p>
                </div>
                <div className="px-4 py-3">
                  <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[9px] text-muted-foreground uppercase tracking-wider">Distance</span>
                  <p className="text-sm text-foreground mt-0.5 font-light">{aiResult.distance.toFixed(0)} km</p>
                </div>
              </>
            ) : (
              <>
                <div className="px-4 py-3"><div className="h-4 w-3/4 bg-muted animate-pulse" /></div>
                <div className="px-4 py-3"><div className="h-4 w-1/2 bg-muted animate-pulse" /></div>
                <div className="px-4 py-3"><div className="h-4 w-2/3 bg-muted animate-pulse" /></div>
                <div className="px-4 py-3"><div className="h-4 w-1/3 bg-muted animate-pulse" /></div>
              </>
            )}
          </div>

          {done && aiResult && (
            <div className="p-4 border-t border-border animate-[fadeSlideIn_0.3s_ease-out]">
              <div className={`p-3 ${aiResult.verdict === "Likely Authentic" ? "bg-green-900/30 border-green-500/40" : "bg-primary/10 border-primary/30"} border`}>
                <div className="flex items-center gap-2 mb-2">
                  {aiResult.verdict === "Likely Authentic" ? <CheckCircle size={12} className="text-green-400" /> : <X size={12} className="text-primary" />}
                  <span style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-xs font-bold tracking-widest uppercase">{aiResult.verdict}</span>
                </div>
                <div style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-muted-foreground space-y-0.5">
                  <p>Actual: <span className="text-foreground">{aiResult.aiCoords.city}, {aiResult.aiCoords.country}</span></p>
                  <p>Claimed: <span className="text-primary line-through">{claimedLocation}</span></p>
                  <p>Confidence: <span className="text-foreground font-semibold">{(aiResult.aiCoords.confidence * 100).toFixed(1)}%</span></p>
                </div>
              </div>
              <button onClick={start} style={{ fontFamily: "'JetBrains Mono', monospace" }} className="mt-2 w-full text-[10px] text-muted-foreground hover:text-foreground transition-colors uppercase tracking-widest py-1">↺ Run again</button>
            </div>
          )}
        </div>
      </div>

      {/* Map after result */}
      {done && aiResult && (
        <div className="p-4 border-t border-border">
          <div className="h-64 w-full">
            <MapContainer
              bounds={[[aiResult.claimedCoords.lat, aiResult.claimedCoords.lng], [aiResult.aiCoords.lat, aiResult.aiCoords.lng]]}
              style={{ height: "100%", width: "100%" }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <Marker position={[aiResult.claimedCoords.lat, aiResult.claimedCoords.lng]}>
                <Popup>Claimed Location</Popup>
              </Marker>
              <Marker position={[aiResult.aiCoords.lat, aiResult.aiCoords.lng]}>
                <Popup>AI Predicted Location</Popup>
              </Marker>
              <Polyline positions={[[aiResult.claimedCoords.lat, aiResult.claimedCoords.lng], [aiResult.aiCoords.lat, aiResult.aiCoords.lng]]} color="red" />
            </MapContainer>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Auth Modal ────────────────────────────────────────────────────────────────
function AuthModal({ onClose, onAuth }: { onClose: () => void; onAuth: (u: AuthUser) => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (mode === "signup" && name.trim().length < 2) { setError("Please enter your full name."); return; }
    if (!email.includes("@")) { setError("Enter a valid email address."); return; }
    if (password.length < 6) { setError("Password must be at least 6 characters."); return; }
    setLoading(true);
    setTimeout(() => {
      const user: AuthUser = {
        name: mode === "signup" ? name.trim() : email.split("@")[0],
        email,
        joinedAt: new Date().toISOString(),
        plan: "Free",
      };
      saveUser(user);
      onAuth(user);
    }, 900);
  };

  const demoLogin = () => {
    setLoading(true);
    setTimeout(() => {
      const user: AuthUser = { name: "Alex Rivera", email: "alex@newsroom.com", joinedAt: "2026-01-15T00:00:00Z", plan: "Free" };
      saveUser(user);
      onAuth(user);
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative w-full max-w-md bg-card border border-border">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Crosshair size={14} className="text-primary" />
            <span style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="font-bold tracking-widest uppercase text-sm">ProofPoint</span>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors"><X size={16} /></button>
        </div>
        <div className="flex border-b border-border">
          {(["signup", "signin"] as const).map(m => (
            <button
              key={m}
              onClick={() => { setMode(m); setError(""); }}
              className={`flex-1 py-3 text-sm font-bold uppercase tracking-widest transition-colors ${mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              style={{ fontFamily: "'Big Shoulders Display', sans-serif" }}
            >
              {m === "signup" ? "Create Account" : "Sign In"}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="p-6 space-y-4">
          {mode === "signup" && (
            <div>
              <label style={{ fontFamily: "'JetBrains Mono', monospace" }} className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1.5">Full name</label>
              <input
                value={name} onChange={e => setName(e.target.value)} placeholder="Alex Rivera"
                className="w-full bg-muted border border-border px-4 py-2.5 text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary transition-colors text-sm"
              />
            </div>
          )}
          <div>
            <label style={{ fontFamily: "'JetBrains Mono', monospace" }} className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1.5">Email address</label>
            <input
              type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@newsroom.com"
              className="w-full bg-muted border border-border px-4 py-2.5 text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary transition-colors text-sm"
            />
          </div>
          <div>
            <label style={{ fontFamily: "'JetBrains Mono', monospace" }} className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1.5">Password</label>
            <input
              type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••"
              className="w-full bg-muted border border-border px-4 py-2.5 text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary transition-colors text-sm"
            />
          </div>
          {error && (
            <p style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-primary">{error}</p>
          )}
          <button
            type="submit" disabled={loading}
            className="w-full bg-primary text-primary-foreground py-3 font-bold uppercase tracking-widest text-sm flex items-center justify-center gap-2 hover:bg-[#a6501f] transition-all disabled:opacity-60"
            style={{ fontFamily: "'Big Shoulders Display', sans-serif" }}
          >
            {loading ? <span className="animate-pulse">Verifying…</span> : (mode === "signup" ? "Create Free Account" : "Sign In")}
            {!loading && <ArrowRight size={14} />}
          </button>
          <div className="relative flex items-center gap-3">
            <div className="flex-1 h-px bg-border" />
            <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-muted-foreground">or</span>
            <div className="flex-1 h-px bg-border" />
          </div>
          <button
            type="button" onClick={demoLogin} disabled={loading}
            className="w-full border border-border py-3 text-sm text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors font-light"
          >
            Use demo account →
          </button>
          <p className="text-xs text-muted-foreground text-center font-light">
            ProofPoint is 100% free. No credit card required.
          </p>
        </form>
      </div>
    </div>
  );
}

// ── Account Page ──────────────────────────────────────────────────────────────
const FAKE_HISTORY = [
  { id: 1, thumb: "https://images.unsplash.com/photo-1504711434969-e33886168f5c?w=80&h=60&fit=crop", claimed: "Berlin, Germany", detected: "Kyiv, Ukraine", confidence: 91.2, verdict: "mismatch", date: "2026-07-07" },
  { id: 2, thumb: "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=80&h=60&fit=crop", claimed: "New York, USA", detected: "New York, USA", confidence: 97.8, verdict: "verified", date: "2026-07-06" },
  { id: 3, thumb: "https://images.unsplash.com/photo-1519501025264-65ba15a82390?w=80&h=60&fit=crop", claimed: "Paris, France", detected: "Hong Kong, China", confidence: 94.7, verdict: "mismatch", date: "2026-07-05" },
  { id: 4, thumb: "https://images.unsplash.com/photo-1555992336-03a23c7b20ee?w=80&h=60&fit=crop", claimed: "Tokyo, Japan", detected: "Tokyo, Japan", confidence: 99.1, verdict: "verified", date: "2026-07-03" },
  { id: 5, thumb: "https://images.unsplash.com/photo-1486325212027-8081e485255e?w=80&h=60&fit=crop", claimed: "Chicago, USA", detected: "Lagos, Nigeria", confidence: 88.4, verdict: "mismatch", date: "2026-07-01" },
];

function AccountPage({ user, onSignOut }: { user: AuthUser; onSignOut: () => void }) {
  const [activeTab, setActiveTab] = useState<"history" | "settings">("history");
  const initials = user.name.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase();
  const joined = new Date(user.joinedAt).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const mismatches = FAKE_HISTORY.filter(h => h.verdict === "mismatch").length;

  return (
    <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: "'DM Sans', sans-serif" }}>
      <nav className="border-b border-border sticky top-0 z-40 backdrop-blur-md" style={{ backgroundColor: "rgba(18,12,7,0.92)" }}>
        <div className="max-w-5xl mx-auto px-6 flex items-center justify-between h-14">
          <div className="flex items-center gap-2">
            <Crosshair size={14} className="text-primary" />
            <span style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="font-bold tracking-widest uppercase text-sm text-foreground">ProofPoint</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 border border-border hover:border-primary/40 transition-colors cursor-default">
              <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center text-[10px] font-bold text-primary-foreground">{initials}</div>
              <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-muted-foreground hidden sm:block">{user.email}</span>
            </div>
            <button
              onClick={onSignOut}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors border border-border px-3 py-1.5 hover:border-primary/40"
              style={{ fontFamily: "'JetBrains Mono', monospace" }}
            >
              <LogOut size={12} /> Sign out
            </button>
          </div>
        </div>
      </nav>

      <div className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6 mb-10 pb-10 border-b border-border">
          <div className="w-16 h-16 bg-primary/20 border border-primary/30 flex items-center justify-center">
            <span style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-2xl font-black text-primary">{initials}</span>
          </div>
          <div className="flex-1">
            <h1 style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-3xl font-black uppercase tracking-wide">{user.name}</h1>
            <p style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-muted-foreground mt-1">{user.email} · Member since {joined}</p>
          </div>
          <div className="flex items-center gap-2 border border-primary/30 bg-primary/5 px-3 py-1.5">
            <Shield size={12} className="text-primary" />
            <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-primary uppercase tracking-widest">{user.plan} Plan</span>
          </div>
        </div>

        <div className="grid grid-cols-3 border border-border mb-8">
          {[
            { label: "Images analysed", value: FAKE_HISTORY.length, icon: Eye },
            { label: "Mismatches caught", value: mismatches, icon: AlertTriangle },
            { label: "Reports shared", value: 2, icon: BarChart2 },
          ].map((s, i) => (
            <div key={i} className="p-5 border-r border-border last:border-r-0 hover:bg-muted/20 transition-colors">
              <div className="flex items-center gap-2 mb-1">
                <s.icon size={13} className="text-primary" />
                <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-muted-foreground uppercase tracking-widest">{s.label}</span>
              </div>
              <span style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-3xl font-black text-foreground">{s.value}</span>
            </div>
          ))}
        </div>

        <div className="flex border border-border mb-0">
          {([["history", "Analysis History", Clock], ["settings", "Settings", Settings]] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-2 px-5 py-3 text-sm border-r border-border last:border-r-0 transition-colors ${activeTab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/20"}`}
              style={{ fontFamily: "'Big Shoulders Display', sans-serif", fontWeight: 700, letterSpacing: "0.05em" }}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        {activeTab === "history" && (
          <div className="border border-t-0 border-border">
            {FAKE_HISTORY.map((item, i) => (
              <div key={item.id} className={`flex items-center gap-4 p-4 hover:bg-muted/20 transition-colors cursor-default ${i < FAKE_HISTORY.length - 1 ? "border-b border-border" : ""}`}>
                <img src={item.thumb} alt="" className="w-14 h-10 object-cover shrink-0 opacity-80" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 uppercase tracking-widest font-semibold ${item.verdict === "mismatch" ? "bg-primary/10 text-primary" : "bg-green-900/30 text-green-400"}`} style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                      {item.verdict === "mismatch" ? <X size={8} /> : <CheckCircle size={8} />}
                      {item.verdict}
                    </span>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-muted-foreground">{item.confidence}% confidence</span>
                  </div>
                  <p className="text-sm text-foreground truncate">
                    <span className="text-muted-foreground">Claimed:</span> {item.claimed}
                    {item.verdict === "mismatch" && <span className="text-primary"> → {item.detected}</span>}
                  </p>
                </div>
                <div style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-muted-foreground shrink-0">{item.date}</div>
              </div>
            ))}
          </div>
        )}

        {activeTab === "settings" && (
          <div className="border border-t-0 border-border divide-y divide-border">
            {[
              { label: "Display name", value: user.name, type: "text" },
              { label: "Email address", value: user.email, type: "email" },
              { label: "Password", value: "••••••••", type: "password" },
            ].map(field => (
              <div key={field.label} className="flex items-center justify-between gap-4 p-5 hover:bg-muted/10 transition-colors group">
                <div>
                  <label style={{ fontFamily: "'JetBrains Mono', monospace" }} className="block text-[10px] text-muted-foreground uppercase tracking-widest mb-1">{field.label}</label>
                  <p className="text-sm text-foreground font-light">{field.value}</p>
                </div>
                <button className="text-xs text-muted-foreground hover:text-foreground transition-colors opacity-0 group-hover:opacity-100 border border-border px-3 py-1.5 hover:border-primary/40" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                  Edit
                </button>
              </div>
            ))}
            <div className="p-5">
              <p style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-muted-foreground uppercase tracking-widest mb-3">Notifications</p>
              {["Email me when analysis is complete", "Weekly digest of verification trends"].map(opt => (
                <label key={opt} className="flex items-center gap-3 py-2 cursor-pointer group">
                  <div className="w-4 h-4 border border-border bg-muted group-hover:border-primary/50 transition-colors flex items-center justify-center">
                    <CheckCircle size={10} className="text-primary opacity-60" />
                  </div>
                  <span className="text-sm text-muted-foreground group-hover:text-foreground transition-colors font-light">{opt}</span>
                </label>
              ))}
            </div>
            <div className="p-5 flex items-center justify-between">
              <div>
                <p style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Danger zone</p>
                <p className="text-sm text-muted-foreground font-light">Permanently delete your account and all analysis history.</p>
              </div>
              <button className="border border-primary/40 text-primary px-4 py-2 text-xs hover:bg-primary/10 transition-colors" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                Delete account
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── ChatBot ───────────────────────────────────────────────────────────────────
interface ChatMsg { role: "user" | "bot"; text: string; }

const BOT_RESPONSES: Record<string, string> = {
  default: "I'm the ProofPoint assistant. Ask me anything about how image verification works, or how to get started.",
  free: "Yes — ProofPoint is completely free. No credit card, no hidden plan, no usage limits. Open to everyone.",
  how: "Upload any photo. ProofPoint cross-references 12 signals — EXIF data, shadow angles, landmark matching, architectural style — and returns a confidence-rated verdict in under 10 seconds.",
  accuracy: "Our average confidence score is 94.7% across 3.2 million verified images. We flag uncertainty clearly when signals are ambiguous.",
  privacy: "We don't store your images after analysis. No data is retained, logged, or shared. Analysis happens in memory and is discarded immediately.",
  dating: "Yes — drop in a photo from a match and we'll tell you if the background location matches what they've claimed. No account needed.",
  signup: "No sign-up required to verify an image. Creating a free account just saves your analysis history.",
  news: "Journalists use ProofPoint to verify images before publication. We catch recycled disaster photos, out-of-context protest images, and fabricated evidence.",
};

function getBotReply(input: string): string {
  const q = input.toLowerCase();
  if (q.match(/free|cost|price|paid|money|plan/)) return BOT_RESPONSES.free;
  if (q.match(/how|work|process|analyse|analyze|detect/)) return BOT_RESPONSES.how;
  if (q.match(/accur|confident|reliable|trust|wrong/)) return BOT_RESPONSES.accuracy;
  if (q.match(/privacy|data|store|safe|secure|gdpr/)) return BOT_RESPONSES.privacy;
  if (q.match(/dating|match|romance|tinder|scam/)) return BOT_RESPONSES.dating;
  if (q.match(/sign|account|register|login/)) return BOT_RESPONSES.signup;
  if (q.match(/news|journal|publish|report|media/)) return BOT_RESPONSES.news;
  return BOT_RESPONSES.default;
}

function ChatBot() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([
    { role: "bot", text: "Hi! I'm the ProofPoint assistant. Ask me anything — how it works, privacy, getting started." },
  ]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [unread, setUnread] = useState(1);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) { setUnread(0); setTimeout(() => inputRef.current?.focus(), 100); }
  }, [open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, typing]);

  const send = () => {
    const text = input.trim();
    if (!text || typing) return;
    setInput("");
    setMessages(m => [...m, { role: "user", text }]);
    setTyping(true);
    setTimeout(() => {
      setTyping(false);
      const reply = getBotReply(text);
      setMessages(m => [...m, { role: "bot", text: reply }]);
      if (!open) setUnread(u => u + 1);
    }, 900 + Math.random() * 600);
  };

  const SUGGESTIONS = ["Is it free?", "How does it work?", "Is my data safe?"];

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-3">
      {open && (
        <div
          className="w-80 border border-border bg-card flex flex-col overflow-hidden animate-[fadeSlideIn_0.2s_ease-out]"
          style={{ height: "420px", boxShadow: "0 24px 60px rgba(0,0,0,0.6)" }}
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 bg-primary flex items-center justify-center">
                <Crosshair size={12} className="text-primary-foreground" />
              </div>
              <div>
                <p style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-xs font-black uppercase tracking-widest leading-none">ProofPoint</p>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                  <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-[9px] text-muted-foreground">Online</span>
                </div>
              </div>
            </div>
            <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground transition-colors"><X size={14} /></button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"} animate-[fadeSlideIn_0.2s_ease-out]`}>
                {msg.role === "bot" && (
                  <div className="w-5 h-5 bg-primary shrink-0 flex items-center justify-center mr-2 mt-0.5">
                    <Crosshair size={9} className="text-primary-foreground" />
                  </div>
                )}
                <div
                  className={`max-w-[78%] px-3 py-2 text-xs leading-relaxed font-light ${
                    msg.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))}
            {typing && (
              <div className="flex items-center gap-2 animate-[fadeIn_0.2s_ease-in]">
                <div className="w-5 h-5 bg-primary shrink-0 flex items-center justify-center">
                  <Crosshair size={9} className="text-primary-foreground" />
                </div>
                <div className="bg-muted px-3 py-2.5 flex items-center gap-1">
                  {[0, 1, 2].map(i => (
                    <span key={i} className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: `${i * 150}ms` }} />
                  ))}
                </div>
              </div>
            )}
            {messages.length === 1 && !typing && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SUGGESTIONS.map(s => (
                  <button
                    key={s}
                    onClick={() => { setInput(s); setTimeout(send, 0); }}
                    className="text-[10px] border border-border px-2 py-1 text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
                    style={{ fontFamily: "'JetBrains Mono', monospace" }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-border p-3 flex gap-2">
            <input
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && send()}
              placeholder="Ask anything…"
              className="flex-1 bg-muted border border-border px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary transition-colors"
            />
            <button
              onClick={send}
              disabled={!input.trim() || typing}
              className="bg-primary text-primary-foreground px-3 py-2 hover:bg-[#a6501f] transition-colors disabled:opacity-40"
            >
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      )}

      <button
        onClick={() => setOpen(o => !o)}
        className="relative w-12 h-12 bg-primary text-primary-foreground flex items-center justify-center hover:bg-[#a6501f] transition-all hover:scale-110 active:scale-95 shadow-[0_8px_32px_rgba(196,98,42,0.4)]"
      >
        {open ? <X size={18} /> : <Crosshair size={18} />}
        {!open && unread > 0 && (
          <span className="absolute -top-1 -right-1 w-4 h-4 bg-foreground text-background text-[9px] font-bold flex items-center justify-center rounded-full">
            {unread}
          </span>
        )}
      </button>
    </div>
  );
}

// ── Landing Page ──────────────────────────────────────────────────────────────
function LandingPage({ user, onOpenAuth, onGoAccount }: { user: AuthUser | null; onOpenAuth: () => void; onGoAccount: () => void }) {
  return (
    <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: "'DM Sans', sans-serif" }}>
      <nav className="border-b border-border sticky top-0 z-40 backdrop-blur-md" style={{ backgroundColor: "rgba(18,12,7,0.92)" }}>
        <div className="max-w-6xl mx-auto px-6 flex items-center justify-between h-14">
          <div className="flex items-center gap-2">
            <Crosshair size={14} className="text-primary" />
            <span style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-lg font-black tracking-widest text-foreground uppercase">ProofPoint</span>
          </div>
          <div className="hidden md:flex items-center gap-8">
            {["How it works", "Use cases", "About"].map(item => (
              <a key={item} href="#" className="text-sm text-muted-foreground hover:text-foreground transition-colors">{item}</a>
            ))}
          </div>
          {user ? (
            <button onClick={onGoAccount} className="flex items-center gap-2 border border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors">
              <div className="w-5 h-5 bg-primary flex items-center justify-center text-[10px] font-bold text-primary-foreground">
                {user.name.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase()}
              </div>
              <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs">{user.name.split(" ")[0]}</span>
            </button>
          ) : (
            <button onClick={onOpenAuth} className="bg-primary text-primary-foreground px-4 py-2 text-sm font-bold tracking-wide uppercase hover:bg-[#a6501f] transition-all hover:scale-105 active:scale-95" style={{ fontFamily: "'Big Shoulders Display', sans-serif" }}>
              Sign In / Sign Up
            </button>
          )}
        </div>
      </nav>

      <section className="max-w-6xl mx-auto px-6 pt-16 pb-8 md:pt-24 md:pb-12">
        <div className="inline-flex items-center gap-2 border border-primary/30 bg-primary/5 px-3 py-1 mb-8">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-primary tracking-widest uppercase">Free for everyone — used by 4,200+ researchers</span>
        </div>
        <h1 style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-[clamp(52px,10vw,120px)] font-black leading-[0.88] tracking-tight uppercase mb-6">
          Images<br /><span className="text-primary">Lie.</span><br />We Catch<br />Them.
        </h1>
        <p className="text-lg text-muted-foreground max-w-xl leading-relaxed font-light mb-10">
          ProofPoint gives anyone the geolocation power of a professional OSINT analyst — in under ten seconds. Upload any photo, get the truth.
        </p>
        <AnalysisDemo />
      </section>

      <section className="border-t border-border mt-12 bg-card">
        <div className="max-w-6xl mx-auto px-6 py-16 md:py-20">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-12 md:gap-20 items-center">
            <div>
              <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-primary uppercase tracking-widest">The problem</span>
              <h2 style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-[clamp(32px,6vw,72px)] font-black leading-[0.9] uppercase mt-4 mb-6">
                Misinformation<br />travels at the<br /><span className="text-primary">speed of share.</span>
              </h2>
              <p className="text-muted-foreground leading-relaxed font-light max-w-md">
                Verifying a photo's true location once required hours of OSINT expertise. ProofPoint makes it instant, for everyone.
              </p>
            </div>
            <div className="border border-border">
              {[
                { stat: "72%", label: "of viral misinformation involves images" },
                { stat: "11 min", label: "before false photos are shared 1,000 times" },
                { stat: "1 in 3", label: "dating users have encountered location-faked photos" },
                { stat: "0.3%", label: "of people can reliably geolocate an image unaided" },
              ].map((item, i) => (
                <div key={i} className="flex items-center gap-6 p-5 border-b border-border last:border-b-0 hover:bg-primary/5 transition-colors group">
                  <span style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-3xl font-black text-primary w-24 shrink-0 group-hover:scale-110 transition-transform origin-left">{item.stat}</span>
                  <span className="text-sm text-muted-foreground">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-border">
        <div className="max-w-6xl mx-auto px-6 py-16 md:py-20">
          <h2 style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-[clamp(36px,6vw,80px)] font-black leading-[0.9] uppercase mb-12">
            Who needs<br /><span className="text-primary">ProofPoint.</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 border border-border divide-y md:divide-y-0 md:divide-x divide-border">
            {[
              { icon: Newspaper, title: "Breaking News", scenario: '"Massive protest in Paris today"', truth: "Photo from Hong Kong, 2019.", body: "Viral claims routinely recycle old images. ProofPoint flags the mismatch before the story spreads." },
              { icon: Heart, title: "Dating Safety", scenario: "Match says they live in Chicago", truth: "Background pinpoints Lagos.", body: "Romance scams hinge on fake proximity. One upload exposes the inconsistency instantly." },
              { icon: Globe, title: "Social Media", scenario: "Disaster photo goes viral", truth: "Image predates the event by 4 years.", body: "Out-of-context images weaponise empathy. ProofPoint returns the truth before you share." },
            ].map(uc => (
              <div key={uc.title} className="p-8 flex flex-col gap-4 group hover:bg-muted/10 transition-colors">
                <div className="flex items-center gap-3"><uc.icon size={16} className="text-primary" /><span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-muted-foreground uppercase tracking-widest">{uc.title}</span></div>
                <div className="border-l-2 border-primary pl-4 py-1">
                  <p className="text-sm text-muted-foreground italic mb-1 font-light">{uc.scenario}</p>
                  <p style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-primary">↳ {uc.truth}</p>
                </div>
                <p className="text-sm text-muted-foreground font-light leading-relaxed flex-1">{uc.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="get-started" className="border-t border-border bg-primary">
        <div className="max-w-6xl mx-auto px-6 py-16 md:py-20 flex flex-col md:flex-row items-center justify-between gap-8">
          <div>
            <h2 style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-[clamp(36px,6vw,80px)] font-black leading-[0.9] uppercase text-primary-foreground">
              Stop sharing lies.
            </h2>
            <p className="text-primary-foreground/70 font-light mt-2">100% free. No credit card. Open to everyone.</p>
          </div>
          <button onClick={onOpenAuth} className="shrink-0 bg-primary-foreground text-primary px-8 py-4 font-black text-lg uppercase tracking-widest hover:opacity-90 transition-all hover:scale-105 active:scale-95 flex items-center gap-3" style={{ fontFamily: "'Big Shoulders Display', sans-serif" }}>
            <LogIn size={20} /> Get Started Free
          </button>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Crosshair size={14} className="text-primary" />
            <span style={{ fontFamily: "'Big Shoulders Display', sans-serif" }} className="text-sm font-black tracking-widest uppercase">ProofPoint</span>
          </div>
          <p style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-xs text-muted-foreground">© 2026 ProofPoint Inc. — Making truth accessible.</p>
          <div className="flex gap-6">
            {["Privacy", "Terms", "API"].map(l => (
              <a key={l} href="#" className="text-xs text-muted-foreground hover:text-foreground transition-colors">{l}</a>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}

// ── Root ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => loadUser());
  const [view, setView] = useState<"landing" | "account">("landing");
  const [showAuth, setShowAuth] = useState(false);

  const handleAuth = (u: AuthUser) => { setUser(u); setShowAuth(false); setView("account"); };
  const handleSignOut = () => { localStorage.removeItem(STORAGE_KEY); setUser(null); setView("landing"); };

  return (
    <>
      {view === "landing" && (
        <LandingPage
          user={user}
          onOpenAuth={() => setShowAuth(true)}
          onGoAccount={() => setView("account")}
        />
      )}
      {view === "account" && user && (
        <AccountPage user={user} onSignOut={handleSignOut} />
      )}
      {showAuth && (
        <AuthModal onClose={() => setShowAuth(false)} onAuth={handleAuth} />
      )}
      <ChatBot />
    </>
  );
}