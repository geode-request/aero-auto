// Aero Auto intro video: ask from your phone -> your PC runs it in Claude Code ->
// you approve the risky step -> done. 1600x1000, 30 fps, loops on the home page.
import React from 'react';
import { AbsoluteFill, Audio, Easing, Img, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

export const DURATION = 960;

const C = {
  bg: '#0a0c10', elev: '#11141a', sunken: '#0d1015', border: '#1e232c', borderStrong: '#2a313c',
  fg: '#e7eaf0', muted: '#9aa3b2', subtle: '#646d7c', accent: '#7aa2ff', accentSoft: 'rgba(122,162,255,0.12)',
  success: '#3ccf7e', warn: '#f0b429',
};
const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
const MONO = '"Cascadia Code", Consolas, ui-monospace, monospace';
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const ease = Easing.bezier(0.2, 0.8, 0.2, 1);

const fade = (f: number, start: number, dur = 12) => interpolate(f, [start, start + dur], [0, 1], { ...clamp, easing: ease });
const fadeOut = (f: number, start: number, dur = 12) => interpolate(f, [start, start + dur], [1, 0], { ...clamp, easing: ease });
const typed = (text: string, f: number, start: number, perFrame = 0.9) => text.slice(0, Math.max(0, Math.floor((f - start) * perFrame)));
/** fade + slide up while appearing */
const rise = (f: number, start: number): React.CSSProperties => ({ opacity: fade(f, start), transform: `translateY(${(1 - fade(f, start)) * 14}px)` });

const PROMPT = 'Sort my vacation photos into folders by month';

// ---- small pieces -------------------------------------------------------------------------
const Check: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = C.success }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
);
const Spinner: React.FC<{ f: number; size?: number }> = ({ f, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ transform: `rotate(${f * 14}deg)` }}><circle cx="12" cy="12" r="9" fill="none" stroke={C.subtle} strokeWidth={3} strokeDasharray="40 20" strokeLinecap="round" /></svg>
);
const Shield: React.FC<{ color: string; size?: number }> = ({ color, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
);
const Folder: React.FC<{ color?: string }> = ({ color = C.accent }) => (
  <svg width={34} height={28} viewBox="0 0 24 20" fill={color} opacity={0.9}><path d="M2 3a2 2 0 0 1 2-2h5l2 2.5h9a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" /></svg>
);

const ToolLine: React.FC<{ f: number; start: number; done: number; name: string; arg: string; note?: string }> = ({ f, start, done, name, arg, note }) => (
  <div style={{ ...rise(f, start), display: 'flex', alignItems: 'center', gap: 12, background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 10, padding: '10px 14px', fontFamily: MONO, fontSize: 17, color: C.muted }}>
    {f >= done ? <Check /> : <Spinner f={f} />}
    <span style={{ color: C.fg, fontWeight: 600 }}>{name}</span>
    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{arg}</span>
    {note && f >= done && <span style={{ marginLeft: 'auto', color: C.success, fontSize: 15, opacity: fade(f, done) }}>{note}</span>}
  </div>
);

// ---- captions ------------------------------------------------------------------------------
const STEPS: [number, number, string, string][] = [
  [70, 290, '1', 'Ask from your phone'],
  [290, 520, '2', 'Your PC does the work with Claude Code'],
  [520, 690, '3', 'You approve anything risky'],
  [690, 850, '4', 'Done, wherever you are'],
];
const Caption: React.FC<{ f: number }> = ({ f }) => (
  <>
    {STEPS.map(([a, b, n, text]) => {
      const o = Math.min(fade(f, a, 14), fadeOut(f, b - 10, 10));
      if (o <= 0) return null;
      return (
        <div key={n} style={{ position: 'absolute', top: 46, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: o, transform: `translateY(${(1 - fade(f, a, 14)) * -12}px)` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 34, fontWeight: 650, color: C.fg, letterSpacing: -0.5 }}>
            <span style={{ display: 'grid', placeItems: 'center', width: 42, height: 42, borderRadius: 12, background: C.accent, color: C.bg, fontSize: 22, fontWeight: 800 }}>{n}</span>
            {text}
          </div>
        </div>
      );
    })}
  </>
);

// ---- phone ---------------------------------------------------------------------------------
const Phone: React.FC<{ f: number }> = ({ f }) => {
  const { fps } = useVideoConfig();
  const enter = spring({ frame: f - 60, fps, config: { damping: 16 } });
  const sent = f >= 178;
  const input = sent ? '' : typed(PROMPT, f, 95, 0.62);
  const approved = f >= 626;
  const tap = interpolate(f, [612, 632], [0, 1], clamp);
  return (
    <div style={{ position: 'absolute', left: 110, top: 150, width: 380, height: 780, borderRadius: 54, background: '#05070a', border: `2px solid ${C.borderStrong}`, padding: 14, boxShadow: '0 40px 80px rgba(0,0,0,.55)', opacity: enter, transform: `translateY(${(1 - enter) * 60}px)` }}>
      <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: 42, background: C.bg, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {/* status + header */}
        <div style={{ height: 36, display: 'flex', justifyContent: 'center', alignItems: 'center' }}><div style={{ width: 110, height: 26, borderRadius: 20, background: '#000' }} /></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 18px', borderBottom: `1px solid ${C.border}` }}>
          <Img src={staticFile('logo.png')} style={{ width: 28, height: 28 }} />
          <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: 2 }}>AERO</span>
          <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: C.muted, border: `1px solid ${C.border}`, borderRadius: 20, padding: '4px 10px' }}>
            <span style={{ width: 8, height: 8, borderRadius: 8, background: C.success }} />PC online
          </span>
        </div>
        {/* chat */}
        <div style={{ flex: 1, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {sent && (
            <div style={{ ...rise(f, 178), alignSelf: 'flex-end', maxWidth: '85%', background: C.accentSoft, border: `1px solid rgba(122,162,255,.25)`, borderRadius: '18px 18px 6px 18px', padding: '10px 14px', fontSize: 16, lineHeight: 1.4 }}>{PROMPT}</div>
          )}
          {f >= 196 && f < 700 && (
            <div style={{ ...rise(f, 196), display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.muted }}>
              <Spinner f={f} size={14} />{f < 300 ? 'Sent to your PC…' : 'Working on your PC…'}
            </div>
          )}
          {f >= 560 && (
            <div style={{ ...rise(f, 560), border: `1px solid ${approved ? 'rgba(60,207,126,.5)' : 'rgba(240,180,41,.55)'}`, background: approved ? 'rgba(60,207,126,.07)' : 'rgba(240,180,41,.07)', borderRadius: 16, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 650 }}><Shield color={approved ? C.success : C.warn} size={18} />{approved ? 'Approved' : 'Approval needed'}</div>
              <div style={{ marginTop: 6, fontFamily: MONO, fontSize: 14, color: C.muted }}>python organize.py</div>
              {!approved ? (
                <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                  <div style={{ position: 'relative', flex: 1, textAlign: 'center', background: C.accent, color: C.bg, borderRadius: 10, padding: '9px 0', fontSize: 15, fontWeight: 700, transform: `scale(${1 - Math.sin(tap * Math.PI) * 0.06})` }}>
                    Approve
                    {tap > 0 && tap < 1 && <div style={{ position: 'absolute', left: '50%', top: '50%', width: 120 * tap, height: 120 * tap, marginLeft: -60 * tap, marginTop: -60 * tap, borderRadius: '50%', border: '3px solid rgba(255,255,255,.8)', opacity: 1 - tap }} />}
                  </div>
                  <div style={{ flex: 1, textAlign: 'center', border: `1px solid ${C.borderStrong}`, borderRadius: 10, padding: '9px 0', fontSize: 15 }}>Reject</div>
                </div>
              ) : <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, color: C.success }}><Check size={14} />Running on your PC</div>}
            </div>
          )}
          {f >= 735 && (
            <div style={{ ...rise(f, 735), maxWidth: '90%', fontSize: 16, lineHeight: 1.45, color: C.fg }}>
              Done! <b>214 photos</b> sorted into <b>12 folders</b>, one for each month.
            </div>
          )}
        </div>
        {/* input */}
        <div style={{ margin: 14, display: 'flex', alignItems: 'center', gap: 10, border: `1px solid ${f > 90 && !sent ? C.accent : C.border}`, background: C.elev, borderRadius: 18, padding: '12px 14px', minHeight: 54 }}>
          <span style={{ flex: 1, fontSize: 15, color: input ? C.fg : C.subtle, lineHeight: 1.35 }}>
            {input || 'Ask Aero anything…'}{!sent && f > 90 && Math.floor(f / 15) % 2 === 0 && <span style={{ color: C.accent }}>|</span>}
          </span>
          <div style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', background: input ? C.accent : C.sunken, transform: `scale(${f >= 170 && f < 180 ? 0.88 : 1})` }}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={input ? C.bg : C.subtle} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </div>
        </div>
      </div>
    </div>
  );
};

// ---- link between phone and PC ---------------------------------------------------------------
const Beam: React.FC<{ f: number; start: number; end: number; reverse?: boolean }> = ({ f, start, end, reverse }) => {
  const o = Math.min(fade(f, start, 8), fadeOut(f, end - 10, 10));
  if (o <= 0) return null;
  const p = interpolate(f, [start, end], [0, 1], clamp);
  const x = reverse ? 600 - p * 100 : 500 + p * 100;
  return (
    <div style={{ position: 'absolute', left: 498, top: 528, width: 104, height: 4, opacity: o }}>
      <div style={{ position: 'absolute', inset: 0, borderRadius: 4, background: `repeating-linear-gradient(90deg, ${C.accent} 0 10px, transparent 10px 18px)`, opacity: 0.35 }} />
      <div style={{ position: 'absolute', left: x - 498 - 9, top: -7, width: 18, height: 18, borderRadius: 18, background: reverse ? C.success : C.accent, boxShadow: `0 0 24px ${reverse ? C.success : C.accent}` }} />
    </div>
  );
};

// ---- PC window -------------------------------------------------------------------------------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PcWindow: React.FC<{ f: number }> = ({ f }) => {
  const { fps } = useVideoConfig();
  const enter = spring({ frame: f - 200, fps, config: { damping: 18 } });
  const approved = f >= 626;
  const scroll = interpolate(f, [690, 730], [0, 120], { ...clamp, easing: ease });
  const said = 'Found 214 photos from January to December. I\'ll write a short script that moves each one into a folder for its month.';
  return (
    <div style={{ position: 'absolute', left: 600, top: 150, width: 900, height: 780, borderRadius: 18, background: C.elev, border: `1px solid ${C.borderStrong}`, boxShadow: '0 40px 90px rgba(0,0,0,.55)', overflow: 'hidden', opacity: enter, transform: `translateX(${(1 - enter) * 80}px)` }}>
      {/* title bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, height: 52, padding: '0 18px', borderBottom: `1px solid ${C.border}` }}>
        {['#ff5d6c', '#f0b429', '#3ccf7e'].map((c) => <span key={c} style={{ width: 13, height: 13, borderRadius: 13, background: c, opacity: 0.75 }} />)}
        <span style={{ marginLeft: 14, fontSize: 16, color: C.muted }}>Aero Auto · Command Center</span>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.fg, background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 8, padding: '5px 11px' }}>
          <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth={2.4} strokeLinecap="round"><path d="M4 17l6-6-6-6M12 19h8" /></svg>Claude Code
        </span>
      </div>
      {/* conversation */}
      <div style={{ position: 'absolute', top: 52, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
        <div style={{ padding: '26px 34px', display: 'flex', flexDirection: 'column', gap: 14, transform: `translateY(${-scroll}px)` }}>
          {f >= 258 && (
            <div style={{ ...rise(f, 258), alignSelf: 'flex-end', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
              <span style={{ fontSize: 13, color: C.subtle, display: 'flex', alignItems: 'center', gap: 6 }}>
                <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={C.subtle} strokeWidth={2.4}><rect x="6" y="2" width="12" height="20" rx="3" /></svg>from your phone
              </span>
              <div style={{ background: C.accentSoft, border: '1px solid rgba(122,162,255,.25)', borderRadius: '18px 18px 6px 18px', padding: '12px 18px', fontSize: 19 }}>{PROMPT}</div>
            </div>
          )}
          {f >= 300 && <ToolLine f={f} start={300} done={335} name="Glob" arg="Pictures/Vacation/**/*.jpg" note="214 files" />}
          {f >= 345 && <ToolLine f={f} start={345} done={378} name="Read" arg="photo dates (EXIF)" note="Jan – Dec" />}
          {f >= 390 && <div style={{ fontSize: 19, lineHeight: 1.5, color: C.fg, minHeight: 58 }}>{typed(said, f, 390, 1.6)}</div>}
          {f >= 470 && <ToolLine f={f} start={470} done={500} name="Write" arg="organize.py" note="saved" />}
          {f >= 515 && (
            <div style={{ ...rise(f, 515), borderRadius: 14, border: `1px solid ${approved ? 'rgba(60,207,126,.5)' : 'rgba(240,180,41,.55)'}`, background: approved ? 'rgba(60,207,126,.06)' : 'rgba(240,180,41,.06)', padding: '16px 18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 19, fontWeight: 650 }}>
                <Shield color={approved ? C.success : C.warn} />Claude Code wants to run a command
                <span style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 500, color: approved ? C.success : C.warn, opacity: approved ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(f / 9)) }}>
                  {approved ? 'Approved from your phone' : 'Waiting for your approval'}
                </span>
              </div>
              <div style={{ marginTop: 10, fontFamily: MONO, fontSize: 17, color: C.muted, background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 12px' }}>python organize.py</div>
            </div>
          )}
          {f >= 640 && <ToolLine f={f} start={640} done={688} name="Bash" arg="python organize.py" note="214 moved" />}
          {f >= 696 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 10 }}>
              {MONTHS.map((m, i) => {
                const s = spring({ frame: f - 696 - i * 2, fps, config: { damping: 12 } });
                return (
                  <div key={m} style={{ display: 'flex', alignItems: 'center', gap: 8, background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 10, padding: '8px 10px', fontSize: 15, opacity: s, transform: `scale(${0.7 + 0.3 * s})` }}>
                    <Folder />2026-{String(i + 1).padStart(2, '0')}
                  </div>
                );
              })}
            </div>
          )}
          {f >= 730 && (
            <div style={{ ...rise(f, 730), display: 'flex', alignItems: 'center', gap: 10, fontSize: 20, fontWeight: 600 }}>
              <Check size={22} />Done. 214 photos sorted into 12 folders.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ---- title + end cards ---------------------------------------------------------------------
const Brand: React.FC<{ size: number }> = ({ size }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: size * 0.35 }}>
    <Img src={staticFile('logo.png')} style={{ width: size, height: size }} />
    <span style={{ fontSize: size * 0.5, fontWeight: 700, letterSpacing: size * 0.08 }}>AERO <span style={{ color: C.muted }}>AUTO</span></span>
  </div>
);

const TitleCard: React.FC<{ f: number }> = ({ f }) => {
  const { fps } = useVideoConfig();
  const s = spring({ frame: f, fps, config: { damping: 15 } });
  const o = fadeOut(f, 58, 14);
  if (o <= 0) return null;
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: o }}>
      <div style={{ transform: `scale(${0.85 + 0.15 * s})`, opacity: s, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
        <Brand size={96} />
        <div style={{ fontSize: 30, color: C.muted, opacity: fade(f, 14) }}>Your AI operations center</div>
      </div>
    </AbsoluteFill>
  );
};

const EndCard: React.FC<{ f: number }> = ({ f }) => {
  const { fps } = useVideoConfig();
  const s = spring({ frame: f - 850, fps, config: { damping: 15 } });
  if (f < 845) return null;
  const lines = ['Ask from anywhere.', 'Runs on your PC.', 'You stay in charge.'];
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: fade(f, 845, 14) * fadeOut(f, DURATION - 12, 12) }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 30, transform: `scale(${0.9 + 0.1 * s})` }}>
        <Brand size={84} />
        <div style={{ display: 'flex', gap: 26, fontSize: 36, fontWeight: 650, letterSpacing: -0.5 }}>
          {lines.map((l, i) => <span key={l} style={{ ...rise(f, 862 + i * 10), color: i === 2 ? C.accent : C.fg }}>{l}</span>)}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---- sound -------------------------------------------------------------------------------------
// [frame, sound, volume]. Sounds are made by scripts/make-sfx.mjs. Frames match the visuals above.
const SFX: [number, string, number][] = [
  [2, 'logo', 0.55],
  [58, 'whoosh', 0.25],
  // typing on the phone (95-172), alternating key sounds with slight timing variation
  ...Array.from({ length: 25 }, (_, i): [number, string, number] => [96 + i * 3 + (i % 3 === 1 ? 1 : 0), i % 2 ? 'key2' : 'key1', 0.32 + (i % 4) * 0.04]),
  [176, 'tap', 0.5],
  [179, 'whoosh', 0.6],
  [202, 'pop', 0.35],
  [258, 'pop', 0.45],
  [300, 'pop', 0.25], [335, 'tick', 0.4],
  [345, 'pop', 0.25], [378, 'tick', 0.4],
  [470, 'pop', 0.25], [500, 'tick', 0.4],
  [515, 'alert', 0.6],
  [560, 'pop', 0.4],
  [618, 'tap', 0.7],
  [614, 'whoosh', 0.35],
  [627, 'approve', 0.55],
  [640, 'pop', 0.25], [688, 'tick', 0.45],
  ...Array.from({ length: 6 }, (_, i): [number, string, number] => [697 + i * 4, 'pop', 0.18]),
  [722, 'whoosh', 0.3],
  [730, 'success', 0.55],
  [736, 'pop', 0.35],
  [848, 'logo', 0.5],
];
const SoundTrack: React.FC = () => (
  <>
    {SFX.map(([at, name, volume], i) => (
      <Sequence key={i} from={at} durationInFrames={60} layout="none">
        <Audio src={staticFile(`sfx/${name}.wav`)} volume={Math.min(1, volume * (name === 'logo' ? 0.6 : 2))} />
      </Sequence>
    ))}
  </>
);

export const Intro: React.FC = () => {
  const f = useCurrentFrame();
  const stage = Math.min(fade(f, 58, 14), fadeOut(f, 832, 14));
  return (
    <AbsoluteFill style={{ background: C.bg, color: C.fg, fontFamily: FONT }}>
      <AbsoluteFill style={{ background: `radial-gradient(60% 50% at 65% 10%, rgba(122,162,255,0.14), transparent), radial-gradient(40% 40% at 10% 90%, rgba(122,162,255,0.07), transparent)` }} />
      <TitleCard f={f} />
      {stage > 0 && (
        <AbsoluteFill style={{ opacity: stage }}>
          <Caption f={f} />
          <Phone f={f} />
          <Beam f={f} start={182} end={250} />
          <Beam f={f} start={612} end={648} />
          <Beam f={f} start={722} end={752} reverse />
          <PcWindow f={f} />
        </AbsoluteFill>
      )}
      <EndCard f={f} />
      <SoundTrack />
    </AbsoluteFill>
  );
};
