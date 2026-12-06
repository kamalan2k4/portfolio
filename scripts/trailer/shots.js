// Trailer shot library, run inside the game page (record.mjs injects it). Each shot:
//   { name, dur, setup: async () => {}, frame: (t, f) => ({ speed, hits }) }
// `speed` is the clock speed this frame (1 real time, <1 slow motion, >1 a speed ramp: whole
// extra game frames per recorded frame). The camera, pose, time and web come from the game's
// film hook (src/game/film.ts); overlays (title cards, bars, flashes) are plain DOM here.
(() => {
  const T = (window.__T = { plan: [], cam: null, montage: {} });
  const H = () => window.__hero;
  const clock = () => window.__clock;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 30000) => {
    const t0 = performance.now();
    while (!fn()) {
      if (performance.now() - t0 > ms) throw new Error("timeout waiting");
      if (clock().virtual) clock().step(1000 / 30);
      await sleep(clock().virtual ? 5 : 30);
    }
  };
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const ease = (x) => {
    x = clamp01(x);
    return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  };
  const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;
  const easeIn = (x) => clamp01(x) ** 3;
  const lerp = (a, b, k) => a + (b - a) * k;
  const mix3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
  const fwd = (yaw) => [-Math.sin(yaw), 0, -Math.cos(yaw)];
  const right = (yaw) => [Math.cos(yaw), 0, -Math.sin(yaw)];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const shake = (t, amp, f = 23) => [Math.sin(t * f) * amp, Math.sin(t * f * 1.37 + 1) * amp, Math.sin(t * f * 0.71 + 2) * amp];
  T.lib = { ease, easeOut, easeIn, lerp, mix3, fwd, right, add, clamp01, shake };

  // ------------------------------------------------------------------ overlay
  const css = document.createElement("style");
  css.textContent = `
    body.film-clean * { visibility: hidden !important; }
    body.film-clean canvas, body.film-clean #film-overlay, body.film-clean #film-overlay *,
    body.film-ui [aria-label="Falling: suit up"], body.film-ui [aria-label="Falling: suit up"] * { visibility: visible !important; }
    body.film-noskip button[class*="tracking"], body.film-noskip nav[aria-label="Game controls"], body.film-noskip [aria-label="Music player"] { visibility: hidden !important; }
    nextjs-portal { display: none !important; }
    #film-overlay { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: var(--font-display, "Space Grotesk", system-ui, sans-serif); }
    #film-overlay .bar { position: absolute; left: 0; right: 0; height: 0; background: #000; }
    #film-overlay .card { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; color: #fff; }
    #film-overlay .fade, #film-overlay .flash, #film-overlay .vig { position: absolute; inset: 0; opacity: 0; }
    #film-overlay .fade { background: #000; }
    #film-overlay .flash { background: #fff; }
    #film-overlay .vig { background: radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%); opacity: 1; }
    #film-overlay .big { font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; text-shadow: 0 0 30px rgba(255,190,90,0.55), 0 4px 18px rgba(0,0,0,0.9); }
    #film-overlay .small { font-family: ui-monospace, monospace; letter-spacing: 0.5em; text-transform: uppercase; opacity: 0.85; }
  `;
  document.head.appendChild(css);
  const ov = document.createElement("div");
  ov.id = "film-overlay";
  ov.innerHTML = `<div class="vig"></div><div class="bar top" style="top:0"></div><div class="bar bottom" style="bottom:0"></div><div class="fade"></div><div class="flash"></div><div class="card"></div>`;
  document.body.appendChild(ov);
  const $ = (s) => ov.querySelector(s);
  T.clean = (on) => document.body.classList.toggle("film-clean", on);
  T.ui = (on) => document.body.classList.toggle("film-ui", on);
  /** Scope bars (2.39:1 at 1). */
  T.bars = (k) => {
    const h = `${k * 12.4}%`;
    $(".top").style.height = h;
    $(".bottom").style.height = h;
  };
  T.fade = (a) => ($(".fade").style.opacity = String(clamp01(a)));
  T.flash = (a) => ($(".flash").style.opacity = String(clamp01(a)));
  T.card = (html, { opacity = 1, scale = 1, dx = 0, dy = 0, blur = 0 } = {}) => {
    const c = $(".card");
    c.innerHTML = html ? `<div style="transform: translate(${dx}px, ${dy}px) scale(${scale}); opacity: ${opacity}; filter: blur(${blur}px)">${html}</div>` : "";
  };
  /** A title slam: big text punches in (scale down from big, a shake), holds, then cuts. */
  T.slam = (text, t, { size = 120, sub = "", color = "#fff", hold = 9 } = {}) => {
    if (t < 0 || t > hold) return T.card("");
    const k = easeOut(t / 0.16);
    const sh = t < 0.3 ? shake(t, (0.3 - t) * 30, 60) : [0, 0, 0];
    T.card(`<div class="big" style="font-size:${size}px;color:${color}">${text}</div>${sub ? `<div class="small" style="font-size:${size * 0.2}px;margin-top:${size * 0.25}px">${sub}</div>` : ""}`, { scale: lerp(1.8, 1, k), opacity: k, dx: sh[0], dy: sh[1], blur: (1 - k) * 8 });
  };

  // ------------------------------------------------------------------ camera
  T.camera = (cam) => {
    const c = T.cam;
    if (!c) return;
    cam.position.set(c.pos[0], c.pos[1], c.pos[2]);
    cam.up.set(0, 1, 0);
    cam.lookAt(c.look[0], c.look[1], c.look[2]);
    if (c.roll) cam.rotateZ(c.roll);
    cam.fov = c.fov ?? 50;
    cam.updateProjectionMatrix();
  };
  T.shoot = (pos, look, fov = 50, roll = 0) => (T.cam = { pos, look, fov, roll });
  T.gameCamera = () => {
    T.cam = null;
    H().film.camera = null;
  };
  T.ownCamera = () => {
    H().film.camera = T.camera;
  };

  // ------------------------------------------------------------------ hero
  T.put = (pos, yaw, mode = "ground", vel = [0, 0, 0]) => {
    const rt = H().rt;
    rt.pos.set(pos[0], pos[1], pos[2]);
    rt.vel.set(vel[0], vel[1], vel[2]);
    rt.yaw = yaw;
    rt.mode = mode;
    rt.grounded = mode === "ground";
  };
  T.hero = async (id) => {
    const g = H().game.getState();
    if (g.hero !== id) g.set({ hero: id });
    // The avatar remounts and loads; give it real time.
    await until(() => window.__hero.game.getState().hero === id, 5000);
    for (let i = 0; i < 20; i++) {
      clock().step(1000 / 30);
      await sleep(40);
    }
  };
  T.resetFilm = () => {
    const f = H().film;
    Object.assign(f, { kinematic: false, timeScale: null, camera: null, pose: null, web: null });
    T.cam = null;
  };
  T.taps = (k) => H().pad.taps[k]++;

  // ------------------------------------------------------------------ frame runner
  T.setup = async (k) => {
    const s = T.plan[k];
    T.resetFilm();
    T.card("");
    T.flash(0);
    T.fade(0);
    T.bars(s.bars ?? 1);
    T.clean(s.clean ?? true);
    T.ui(Boolean(s.ui));
    document.body.classList.toggle("film-noskip", s.clean === false);
    if (s.setup) await s.setup();
  };
  T.frame = (k, t, f) => {
    const s = T.plan[k];
    const r = (s.frame && s.frame(t, f)) || {};
    const speed = r.speed ?? 1;
    if (speed >= 1) for (let i = 0; i < Math.round(speed); i++) clock().step(1000 / 30);
    else clock().step((1000 / 30) * speed);
    return r.hits ?? [];
  };

  // ------------------------------------------------------------------ shots
  const LINES = { ironman: "ONE ARMOUR.", spiderman: "ONE SUIT.", human: "NO SUIT NEEDED." };
  const ACCENT = { ironman: "#ffcf6e", spiderman: "#ff4b4b", human: "#7fe7ff" };

  T.init = (which) => {
    T.which = which;
    T.plan = [
      ...opening(which),
      ...((T.montage[which] ?? (() => []))()),
    ];
  };

  function opening(which) {
    return [
      {
        name: "cold-open",
        dur: 3.2,
        bars: 0,
        setup: async () => {
          clock().start();
          // Hold the fall at its start until the cards are done.
          window.__fall.t = 0;
          T.fade(1);
        },
        frame: (t) => {
          window.__fall.t = 0;
          T.fade(1);
          const beats = [0.15, 1.05, 1.95];
          const lines = ["ONE CITY.", "ONE MAN.", LINES[which]];
          let i = -1;
          for (let k = 0; k < 3; k++) if (t >= beats[k]) i = k;
          if (i >= 0) T.slam(lines[i], t - beats[i], { size: i === 2 ? 132 : 110, color: i === 2 ? ACCENT[which] : "#fff" });
          const hits = beats.filter((b) => t >= b && t - 1 / 30 < b).map(() => "slam");
          return { speed: 1, hits };
        },
      },
      {
        name: "the-fall",
        dur: 5.4,
        bars: 1,
        setup: async () => {
          window.__fall.t = 0;
          T.card("");
        },
        frame: (t) => {
          // Into the tunnel at speed, a ramp through the middle, real time for the exit.
          T.fade(t < 0.3 ? 1 - t / 0.3 : 0);
          if (t > 1.2 && t < 2.3) T.slam("ENTER", t - 1.2, { size: 90, sub: "Kamalan's universe" });
          else T.card("");
          const speed = t < 1.2 ? 1 : t < 4.2 ? 2 : 1;
          return { speed, hits: t < 1 / 30 ? ["whoosh"] : t >= 1.2 && t - 1 / 30 < 1.2 ? ["slam"] : [] };
        },
      },
      {
        name: "arrival",
        dur: 8.4,
        setup: async () => {
          window.__fall.t = 10.5;
          await until(() => window.__hero && window.__hero.game.getState().phase === "landing", 60000);
        },
        frame: (t) => {
          const o = H().opening;
          T.card("");
          // Portal and drop at speed, the canopy glide ramped, real time for the cut-away and the
          // slow-motion landing.
          let speed = 1;
          if (o.chuteAt < 0) speed = 1;
          else if (o.cutAt < 0) speed = 3;
          const hits = [];
          if (o.since >= 0 && o.since < 0.06) hits.push("impact");
          if (H().game.getState().phase === "play") speed = 1;
          return { speed, hits };
        },
      },
    ];
  }
})();

// ====================================================================== montages
(() => {
  const T = window.__T;
  const { ease, easeOut, easeIn, lerp, mix3, fwd, right, add, clamp01, shake } = T.lib;
  const H = () => window.__hero;
  const rt = () => H().rt;
  const film = () => H().film;
  const clock = () => window.__clock;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const P = () => [rt().pos.x, rt().pos.y, rt().pos.z];
  const POSTER = [0, 40.4, -56.8];
  const hit = (t, at) => t >= at && t - 1 / 30 < at;
  /** Steps the game (unrecorded) until a condition holds. */
  const settle = async (fn, ms = 20000) => {
    const t0 = performance.now();
    while (!fn()) {
      if (performance.now() - t0 > ms) {
        console.error("settle timeout");
        return false;
      }
      clock().step(1000 / 30);
      await sleep(4);
    }
    return true;
  };
  const steps = async (n) => {
    for (let i = 0; i < n; i++) {
      clock().step(1000 / 30);
      await sleep(4);
    }
  };
  const ground = (x, z) => H().city.supportBelow(x, z, 400);
  const plaza = () => [H().opening.x, 0, H().opening.z];
  /**
   * The masala hero angle: the lens near the ground beside him, a wide lens tilted up so he
   * towers in the foreground and the giant screen fills the sky behind. side: radians round him
   * from straight behind (towards the poster).
   */
  T.heroLow = (a, side, dist, tilt, fov) => {
    const dx = POSTER[0] - a[0];
    const dz = POSTER[2] - a[2];
    const base = Math.atan2(-dx, -dz) + side;
    const cam = [a[0] + Math.sin(base) * dist, a[1] + 0.25, a[2] + Math.cos(base) * dist];
    const hx = a[0] - cam[0];
    const hz = a[2] - cam[2];
    const hl = Math.hypot(hx, hz) || 1;
    return [cam, [cam[0] + (hx / hl) * 10, cam[1] + tilt * 10, cam[2] + (hz / hl) * 10], fov];
  };
  /** True if a point is inside (or within m of) a building box. */
  const solid = (q, m = 1) => H().city.buildings.some((b) => q[0] > b.minX - m && q[0] < b.maxX + m && q[2] > b.minZ - m && q[2] < b.maxZ + m && q[1] > b.bottom - m && q[1] < b.top + m);
  /** Pulls a camera position in towards the subject until it is out of the buildings. */
  const clearCam = (subject, cam) => {
    for (let k = 1; k > 0.15; k -= 0.05) {
      const q = [subject[0] + (cam[0] - subject[0]) * k, subject[1] + (cam[1] - subject[1]) * k, subject[2] + (cam[2] - subject[2]) * k];
      if (!solid(q)) return q;
    }
    return cam;
  };
  const endCard = (title, sub, color) => ({
    name: "end-card",
    dur: 5,
    bars: 0,
    frame: (t) => {
      T.fade(1);
      if (t < 2.6) T.slam(title, t - 0.1, { size: 150, color, sub });
      else T.slam("KAMALAN'S UNIVERSE", t - 2.6, { size: 84, sub: "Play it · kamalan-cs.vercel.app" });
      return { hits: hit(t, 0.1) || hit(t, 2.6) ? ["boom"] : [] };
    },
  });
  /** Makes sure he's standing, unsuited, in control, nothing playing. */
  const standAsHuman = async () => {
    const g = H().game.getState();
    if (g.phase !== "play") await settle(() => H().game.getState().phase === "play");
    if (H().seq.active) H().suits.skipSeq();
    await settle(() => !H().seq.active);
    H().game.getState().set({ suitUi: "none", welcome: 0 });
  };
  /** Loads a hero model once (so a later swap doesn't stall on the download). */
  const warm = async (id) => {
    const g = H().game.getState();
    const was = g.hero;
    g.set({ hero: id });
    await sleep(2500);
    await steps(10);
    H().game.getState().set({ hero: was });
    await sleep(800);
    await steps(10);
  };
  const selector = (focus) => ({
    name: "selector",
    dur: 2.6,
    clean: false,
    bars: 0,
    setup: async () => {
      await standAsHuman();
      await warm(focus === "ironman" ? "spiderman" : "ironman");
      await warm(focus);
      H().game.getState().set({ suitUi: "selector", suitFocus: focus });
      await steps(20);
    },
    frame: (t) => ({ speed: 1, hits: hit(t, 0.05) ? ["chime"] : [] }),
  });
  const suitUp = (id, ramp) => ({
    name: `suit-up-${id}`,
    dur: id === "ironman" ? 9.5 : 5.2,
    clean: false,
    bars: 0,
    setup: async () => {
      if (id === "ironman") await settle(() => H().seq.ironReady, 60000);
      H().suits.chooseSuit(id);
      await settle(() => H().seq.active);
    },
    frame: (t) => {
      const st = H().seq.t;
      return { speed: H().seq.active ? ramp(st) : 1, hits: [] };
    },
  });

  // -------------------------------------------------------------- shared hero beats
  /** Kinematic hover/ flight helper: sets position and a velocity (for the pose) from a path. */
  const flyAlong = (path, t, dt = 1 / 30) => {
    const a = path(t);
    const b = path(t + dt);
    T.put(a, rt().yaw, "fly", [(b[0] - a[0]) / dt, (b[1] - a[1]) / dt, (b[2] - a[2]) / dt]);
    return a;
  };

  /** Finds a tall roof with an open east drop (for perching). */
  const roofEdge = () => {
    const b = H().city.buildings.filter((b) => !b.landmark && b.top > 40 && b.top < 80 && b.maxX - b.minX > 8 && b.maxZ - b.minZ > 8 && H().city.supportBelow(b.maxX + 2, (b.minZ + b.maxZ) / 2, b.top) < b.top - 20).sort((a, b) => a.top - b.top)[0];
    return { maxX: b.maxX, cz: (b.minZ + b.maxZ) / 2, top: b.top };
  };
  const perchShot = (name, dur) => ({
    name,
    dur,
    setup: async () => {
      const r = roofEdge();
      T.put([r.maxX - 0.9, r.top, r.cz], -Math.PI / 2, "ground");
      rt().camYaw = -Math.PI / 2;
      await steps(15);
      H().pad.taps.interact++;
      await settle(() => rt().mode === "perch", 4000);
      await steps(40);
      T.ownCamera();
      T.perchAt = P();
    },
    frame: (t) => {
      // A slow orbit round him on the lip, the city below.
      const p = T.perchAt;
      const a = -Math.PI / 2 + Math.PI * 0.3 + t * 0.55;
      const r = 4.2 - t * 0.12;
      T.shoot([p[0] + Math.sin(a) * r, p[1] + 1.1 + Math.sin(t * 0.8) * 0.3, p[2] + Math.cos(a) * r], [p[0], p[1] + 0.6, p[2]], 46);
      return { speed: 0.8 };
    },
  });

  // ============================================================== IRON MAN
  T.montage.ironman = () => [
    selector("ironman"),
    suitUp("ironman", (st) => (st < 3.6 ? 3 : st < 10.2 ? 2 : st < 14.4 ? 1 : st < 15.6 ? 0.5 : 1)),
    {
      name: "take-off",
      dur: 3.2,
      setup: async () => {
        if (H().seq.active) H().suits.skipSeq();
        await settle(() => !H().seq.active && H().game.getState().hero === "ironman");
        await steps(30);
        T.base = P();
        T.base[1] = ground(T.base[0], T.base[2]);
        film().kinematic = true;
        rt().cine.cool = 99;
        T.ownCamera();
      },
      frame: (t) => {
        const b = T.base;
        const yaw = Math.PI; // facing south, towards the lens
        rt().yaw = yaw;
        const u = clamp01((t - 0.7) / 2.5);
        if (t < 0.7) {
          T.put(b, yaw, "ground");
          film().pose = { iron: { crouch: 1 }, rate: 10 };
        } else {
          film().pose = null;
          flyAlong((s) => [b[0], b[1] + 16 * easeIn(clamp01((s - 0.7) / 2.5)) ** 0.8, b[2]], t);
        }
        const sh = t > 0.7 && t < 1.3 ? shake(t, 0.05) : [0, 0, 0];
        T.shoot(add([b[0] + 1.2, b[1] + 0.35 + 3 * u, b[2] + 4.6 + 2.5 * u], sh), [b[0], rt().pos.y + 1.1, b[2]], 58 - 10 * u);
        return { speed: t > 0.7 && t < 1.4 ? 0.35 : 1, hits: hit(t, 0.7) ? ["boom"] : [] };
      },
    },
    {
      name: "canyon-run",
      dur: 4.6,
      setup: async () => {
        film().kinematic = true;
        T.ownCamera();
        rt().yaw = 0;
      },
      frame: (t) => {
        const path = (s) => [-42 + Math.sin(s * 1.3) * 2, 24 + Math.sin(s * 0.9) * 1.2, 110 - 30 * s];
        rt().yaw = 0;
        const p = flyAlong(path, t);
        if (hit(t, 3.0)) Object.assign(rt().stunt, { kind: 3, t: 0, dur: 0.9 });
        let pos, look, fov;
        if (t < 1.9) {
          pos = add(p, [0.3, 1.5, 3.8]);
          look = add(p, [0, 1.1, -10]);
          fov = 62;
          pos = add(pos, shake(t, 0.08, 31));
        } else if (t < 2.25) {
          // Whip pan round to the side.
          const k = ease((t - 1.9) / 0.35);
          pos = add(p, [lerp(0.3, 5.5, k), lerp(1.5, 1.1, k), lerp(3.8, -1, k)]);
          look = add(p, [0, lerp(1.1, 1, k), lerp(-10, 0, k)]);
          fov = lerp(62, 42, k);
        } else {
          pos = add(p, [5.5, 1.1, -1.5 - (t - 2.25) * 1.5]);
          look = add(p, [0, 1, 0]);
          fov = 42;
        }
        T.shoot(pos, look, fov);
        return { speed: t > 2.9 && t < 3.6 ? 0.5 : 1, hits: hit(t, 1.9) || hit(t, 3.0) ? ["whoosh"] : [] };
      },
    },
    {
      name: "repulsor",
      dur: 3.4,
      setup: async () => {
        // A parked or passing car on an avenue, Iron Man hovering behind and above it.
        // On the open north-south avenue so he can hang behind it with nothing in the way.
        const car = H().cars.filter((c) => c.state !== "wreck" && c.kind !== 3 && Math.abs(c.x + 42) < 5 && c.z > 20 && c.z < 160).sort((a, b) => a.z - b.z)[0] ?? H().cars.find((c) => c.state !== "wreck" && c.kind !== 3);
        car.state = "parked";
        car.speed = 0;
        T.car = [car.x, car.y, car.z];
        film().kinematic = true;
        T.ownCamera();
      },
      frame: (t) => {
        const c = T.car;
        const hov = [c[0] + 1.5, c[1] + 6 + Math.sin(t * 2) * 0.2, c[2] + 13];
        const yaw = Math.atan2(-(c[0] - hov[0]), -(c[2] - hov[2]));
        T.put(hov, yaw, "fly", [0, 0, 0]);
        // Over the shoulder, the car at the centre of frame (that's where he aims).
        const r = right(yaw);
        const f = fwd(yaw);
        const cam = add(add(hov, f, -4), r, 2.2);
        cam[1] += 1.7;
        T.shoot(cam, mix3([hov[0], hov[1] + 1.1, hov[2]], [c[0], c[1] + 0.6, c[2]], 0.4), 50);
        if (hit(t, 0.6) || hit(t, 0.95) || hit(t, 1.3)) H().pad.taps.fire++;
        if (hit(t, 1.9)) H().pad.taps.alt++;
        return { speed: t > 1.85 && t < 2.8 ? 0.4 : 1, hits: hit(t, 0.6) || hit(t, 1.9) ? ["blast"] : [] };
      },
    },
    {
      name: "poster-approach",
      dur: 4.6,
      setup: async () => {
        film().kinematic = true;
        T.ownCamera();
      },
      frame: (t) => {
        rt().yaw = 0;
        const path = (s) => [0.5, lerp(33, 38, easeOut(s / 3.6)), lerp(70, -20, easeOut(s / 3.6))];
        const p = flyAlong(path, t);
        // Tight behind his helmet, then a crane up and out: the screen fills the frame from his angle.
        const k = ease((t - 1.6) / 2.6);
        const cam = add(p, [lerp(0.5, 3.5, k), lerp(1.75, 4.5, k), lerp(1.6, 7, k)]);
        const look = mix3(add(p, [0, 1.7, -10]), POSTER, k);
        T.shoot(cam, look, lerp(50, 58, k));
        return { speed: t < 1.6 ? 1 : 0.7, hits: hit(t, 2.2) ? ["reveal"] : [] };
      },
    },
    {
      name: "poster-gaze",
      dur: 5.2,
      setup: async () => {
        film().kinematic = true;
        T.ownCamera();
        T.hover = [0.5, 38, -20];
      },
      frame: (t) => {
        const h = add(T.hover, [0, Math.sin(t * 1.7) * 0.12, 0]);
        T.put(h, 0, "fly", [0, 0, 0]);
        // He takes it in, then answers it: the flat palm, "I like this".
        film().pose = t < 1.5 ? { iron: {}, head: { turn: 0, nod: -0.25, tilt: 0.05 } } : { iron: {}, likeThis: t - 1.5 };
        const k = ease(t / 5);
        // Between him and the screen, low, looking back up at him lit by it.
        T.shoot([h[0] - 2.2 + k * 1.2, h[1] - 0.6, h[2] - 4.6 + k * 0.8], [h[0], h[1] + 1.45, h[2]], 40);
        return { speed: 1, hits: hit(t, 1.5) ? ["slam"] : [] };
      },
    },
    {
      name: "poster-orbit",
      dur: 4.4,
      setup: async () => {
        film().kinematic = true;
        T.ownCamera();
      },
      frame: (t) => {
        const h = add(T.hover, [0, Math.sin(t * 1.7) * 0.12, 0]);
        T.put(h, 0, "fly", [0, 0, 0]);
        film().pose = { iron: {}, likeThis: 1.2 + t };
        // A slow-motion half orbit from his side round behind him: him against the giant screen.
        // From his front-left round to behind him, ending with the giant screen past his shoulder.
        const a = Math.PI * 0.62 - Math.PI * 0.55 * ease(t / 4.4);
        const r = 4.6 + t * 0.5;
        T.shoot([h[0] + Math.sin(a) * r, h[1] + 1.3 + t * 0.2, h[2] + Math.cos(a) * r], [h[0], h[1] + 1.2, h[2]], 46);
        return { speed: 0.6 };
      },
    },
    {
      name: "hero-landing",
      dur: 3.6,
      setup: async () => {
        const q = plaza();
        q[1] = ground(q[0], q[2]);
        T.land = q;
        film().kinematic = false;
        film().timeScale = 1;
        rt().cine.cool = 99;
        // Coming in from behind the lens side so he lands facing it.
        T.put([q[0], q[1] + 16, q[2] - 6], Math.PI, "fly", [0, -32, 12]);
        H().pad.down = true;
        T.ownCamera();
        T.landed = -1;
        T.spot = null;
      },
      frame: (t) => {
        const q = T.land;
        if (rt().mode === "ground" && T.landed < 0) {
          T.landed = t;
          H().pad.down = false;
        }
        const since = T.landed < 0 ? -1 : t - T.landed;
        const p = P();
        if (since >= 0 && !T.spot) T.spot = p;
        const o = T.spot ?? p;
        T.shoot([o[0] + 1.6, q[1] + 0.55, o[2] + 3.4], [o[0], q[1] + 1.4 + (since < 0 ? Math.min(3, p[1] - q[1]) : 0), o[2]], 46);
        return { speed: since >= 0 && since < 0.7 ? 0.3 : 1, hits: since >= 0 && since < 1 / 30 + 0.001 ? ["impact"] : [] };
      },
    },
    {
      name: "swag",
      dur: 3.8,
      setup: async () => {
        film().kinematic = true;
        T.ownCamera();
        T.base = P();
      },
      frame: (t) => {
        const b = T.base;
        T.put(b, Math.PI, "ground");
        film().pose = t < 1.9 ? { iron: { wave: 1 } } : { iron: { hipsHands: 1 } };
        const k = ease(t / 3.8);
        T.shoot([b[0] + 0.6, b[1] + 0.45, b[2] + lerp(5, 3, k)], [b[0], b[1] + 1.55, b[2]], 44);
        return { speed: 1 };
      },
    },
    endCard("IRON MAN", "Mark 85", "#ffcf6e"),
  ];

  // ============================================================== SPIDER-MAN
  T.montage.spiderman = () => [
    selector("spiderman"),
    suitUp("spiderman", (st) => (st < 1.0 ? 1 : st < 3.8 ? 1 : st < 4.4 ? 0.5 : 1)),
    {
      name: "backflip",
      dur: 2.8,
      setup: async () => {
        if (H().seq.active) H().suits.skipSeq();
        await settle(() => !H().seq.active && H().game.getState().hero === "spiderman");
        await steps(20);
        rt().cine.cool = 0;
        H().pad.taps.stunt++;
      },
      frame: () => ({ speed: 1 }),
    },
    {
      name: "swing",
      dur: 7.2,
      setup: async () => {
        // Scripted, so every take swings down the middle of the avenue: three pendulum arcs on
        // webs to the walls either side, a slow-motion flip between the first two.
        rt().cine.cool = 99;
        film().kinematic = true;
        T.ownCamera();
        T.low = null;
      },
      frame: (t) => {
        const Z = 112;
        const ARC = 1.5;
        const GAP = [0.75, 0.35];
        // Segment starts: arc0, gap0, arc1, gap1, arc2.
        const s0 = 0, g0 = ARC, s1 = g0 + GAP[0], g1 = s1 + ARC, s2 = g1 + GAP[1], end = s2 + ARC;
        const arcAt = (i, u) => {
          const z0 = Z - i * 40 - (i > 0 ? 14 : 0) - (i > 1 ? 7 : 0);
          const side = i % 2 ? 1 : -1;
          const x = -42 + side * 2.2 * Math.sin(Math.PI * u);
          const y = 34 - 14 * Math.sin(Math.PI * u);
          return { pos: [x, y, z0 - 40 * u], anchor: [-42 + side * 9, 64, z0 - 20], lean: (u - 0.5) * 1.1, side };
        };
        let pos;
        let pose;
        let web = null;
        if (t < g0 || (t >= s1 && t < g1) || (t >= s2 && t < end) || t >= end) {
          const i = t < g0 ? 0 : t < g1 ? 1 : 2;
          const u = clamp01((t - [s0, s1, s2][i]) / ARC);
          const a = arcAt(i, u);
          pos = a.pos;
          web = u < 0.92 ? a.anchor : null;
          pose = { weights: { swing: 1 }, pitch: a.lean, roll: -a.side * 0.15, rate: 12 };
          if (t >= end) {
            // Last release: up and out of the shot.
            const k = t - end;
            pos = [pos[0], pos[1] + 14 * k - 4 * k * k, pos[2] - 26 * k];
            web = null;
            pose = { weights: { leap: 1 }, rate: 8 };
          }
        } else {
          // Released: a ballistic hop between the arcs; the first one with a front flip.
          const i = t < s1 ? 0 : 1;
          const g = t - (i ? g1 : g0);
          const dur = GAP[i];
          const a = arcAt(i, 1);
          const b = arcAt(i + 1, 0);
          const k = g / dur;
          pos = [lerp(a.pos[0], b.pos[0], k), lerp(a.pos[1], b.pos[1], k) + 4 * Math.sin(Math.PI * k), lerp(a.pos[2], b.pos[2], k)];
          pose = i === 0 ? { weights: { tuck: 1 }, pitch: -Math.PI * 2 * ease(k), snap: true, rate: 16 } : { weights: { leap: 1 }, rate: 10 };
        }
        rt().yaw = 0;
        T.put(pos, 0, "air", [0, 0, -26]);
        film().pose = pose;
        film().web = web ? new (rt().pos.constructor)(web[0], web[1], web[2]) : null;
        const p = pos;
        if (t < s1 + 0.4 || t >= s2 + 0.2) {
          // Chase from behind and above, kept out of the walls.
          T.shoot(clearCam([p[0], p[1] + 1, p[2]], [-42 + (p[0] + 42) * 0.6 + 0.8, p[1] + 1.7, p[2] + 4.4]), [p[0], p[1] + 0.9, p[2] - 2], 56);
        } else {
          // Tracking alongside him.
          T.shoot(clearCam([p[0], p[1] + 1, p[2]], [p[0] + 6.5, p[1] + 1.2, p[2] + 1.5]), [p[0], p[1] + 0.9, p[2]], 46);
        }
        const hits = [];
        if (hit(t, 0.02) || hit(t, s1) || hit(t, s2)) hits.push("whoosh");
        return { speed: t > g0 && t < s1 ? 0.35 : 1, hits };
      },
    },
    {
      name: "wall-run",
      dur: 3.2,
      setup: async () => {
        T.low = null;
        H().pad.move.y = 0;
        H().pad.jumpHeld = false;
        const B = H().city.buildings;
        const b = B.find((b) => !b.landmark && b.bottom === 0 && b.top > 30 && b.maxZ - b.minZ > 30 && ground(b.maxX + 3, (b.minZ + b.maxZ) / 2) < 0.5 && ground(b.maxX + 3, b.maxZ - 2) < 0.5);
        T.put([b.maxX + 1.2, Math.min(18, b.top - 8), b.maxZ - 3], 0, "air", [-4, 1, -20]);
        rt().camYaw = -Math.PI / 2;
        rt().cine.cool = 99;
        T.wall = b;
        await settle(() => rt().mode === "wallrun", 3000);
        T.ownCamera();
      },
      frame: (t) => {
        const p = P();
        const b = T.wall;
        T.shoot([b.maxX + 7, p[1] - 1.5, p[2] - 9 + t * 4], [p[0], p[1] + 1, p[2]], 50);
        return { speed: 0.7 };
      },
    },
    {
      name: "hang-wave",
      dur: 6.6,
      setup: async () => {
        film().kinematic = true;
        T.ownCamera();
        T.hang = [-1.5, 35, -52.3];
        T.anchor = [-1.5, 64, -57.2];
        T.floor = ground(-1.5, -52.3);
      },
      frame: (t) => {
        const a = T.hang;
        const hits = [];
        const yaw = Math.PI; // facing the lens, south
        if (t < 3.6) {
          // Zip down the line upside down, hang, and the "hi".
          const y = lerp(50, a[1], easeOut(t / 1.3)) + Math.sin(t * 1.4) * 0.15;
          T.put([a[0], y, a[2]], yaw, "air");
          film().pose = { weights: t > 1.5 ? { hang: 1, wave: 1 } : { hang: 1 }, pitch: Math.PI, snap: true, rate: 10 };
          H().film.web = new (rt().pos.constructor)(T.anchor[0], T.anchor[1], T.anchor[2]);
          // The camera starts upside down (his view of the city) and rights itself.
          const roll = Math.PI * (1 - ease(t / 1.4));
          T.shoot([a[0] + 1.6, a[1] - 0.2, a[2] + 3.6], [a[0] - 1.2, a[1] + 0.5, a[2]], 46, roll);
          if (hit(t, 1.5)) hits.push("chime");
        } else {
          // Let go: a front flip on the way down, into the three-point landing.
          H().film.web = null;
          const s = t - 3.6;
          const fall = Math.sqrt((a[1] - T.floor) / 15);
          if (s < fall) {
            const y = a[1] - 15 * s * s;
            T.put([a[0], Math.max(T.floor, y), a[2]], yaw, "air");
            film().pose = { weights: { tuck: 1 }, pitch: Math.PI + Math.PI * ease(s / 1.1), snap: true, rate: 16 };
          } else {
            T.put([a[0], T.floor, a[2]], yaw, "ground");
            film().pose = { weights: { land: 1 }, pitch: 0, snap: true, sink: 0.56, rate: 40 };
          }
          if (hit(s, fall)) hits.push("impact");
          T.shoot([a[0] + 1.5, T.floor + 0.5, a[2] + 3.2], [a[0], Math.max(T.floor + 1, a[1] - 15 * s * s) * 0.7 + 0.3 * T.floor + 0.4, a[2]], 50);
        }
        const s = t - 3.6;
        return { speed: s > 1.2 && s < 1.9 ? 0.3 : 1, hits };
      },
    },
    {
      name: "poster-like",
      dur: 5.2,
      setup: async () => {
        film().kinematic = true;
        T.ownCamera();
      },
      frame: (t) => {
        // Stuck to the tower's face just under the screen, looking up at it, then answering it
        // with the flat palm. The camera looks up past him at "I LIKE THIS".
        const k = ease(t / 5.2);
        const a = [2.2, 19.2, -57.5 + 0.38];
        T.put(a, 0, "air");
        film().pose = t < 1.6 ? { weights: { climb: 1 }, head: { turn: 0.15, nod: -0.55, tilt: 0 }, rate: 10 } : { weights: { climb: 0.6 }, likeThis: t - 1.6, head: { turn: 0.25, nod: -0.45, tilt: 0.1 }, rate: 10 };
        const side = lerp(0.45, -0.25, k);
        const d = lerp(3.6, 3, k);
        T.shoot([a[0] + Math.sin(side) * d, a[1] - 1.3, a[2] + Math.cos(side) * d], [a[0] - 0.3, a[1] + 2.3, a[2]], 70);
        return { speed: 1, hits: hit(t, 1.6) ? ["slam"] : [] };
      },
    },
    perchShot("perch", 5.2),
    endCard("SPIDER-MAN", "Nanotech suit", "#ff4b4b"),
  ];

  // ============================================================== KAMALAN
  T.montage.human = () => [
    {
      name: "choice",
      dur: 2.4,
      clean: false,
      bars: 0,
      setup: async () => {
        await standAsHuman();
        await warm("ironman");
        H().game.getState().set({ suitUi: "choice" });
        await steps(15);
      },
      frame: (t) => {
        if (hit(t, 1.8)) H().game.getState().set({ suitUi: "none" });
        return { speed: 1, hits: hit(t, 1.8) ? ["chime"] : [] };
      },
    },
    {
      name: "swagger",
      dur: 4.4,
      setup: async () => {
        H().game.getState().set({ suitUi: "none" });
        let s = 100;
        for (let z = 120; z > -100; z -= 4) if (ground(-42, z) < 0.5 && ground(-42, z + 12) < 0.5) {
          s = z;
          break;
        }
        T.put([-42, 0, s], Math.PI, "ground");
        rt().camYaw = Math.PI;
        H().pad.move.y = 0.45;
        await steps(20);
        T.ownCamera();
      },
      frame: (t) => {
        const p = P();
        T.shoot([p[0] + 0.7, 0.42, p[2] + 3.8], [p[0], 1.45, p[2]], 44);
        if (hit(t, 4.3)) H().pad.move.y = 0;
        return { speed: 1 };
      },
    },
    {
      name: "gestures",
      dur: 5.6,
      setup: async () => {
        H().pad.move.y = 0;
        await steps(20);
        T.base = P();
        T.ownCamera();
      },
      frame: (t) => {
        const b = T.base;
        rt().yaw = Math.PI;
        if (hit(t, 0.2) || hit(t, 2.1) || hit(t, 3.8)) H().pad.taps.fire++;
        const k = ease(t / 5.6);
        T.shoot([b[0] - 0.8 + k * 1.4, 1.35, b[2] + 2.4 - k * 0.5], [b[0], 1.55, b[2]], 38);
        return { speed: 1, hits: hit(t, 0.2) ? ["chime"] : [] };
      },
    },
    {
      name: "parkour",
      dur: 3.6,
      setup: async () => {
        rt().cine.cool = 0;
        H().pad.move.y = 1;
        H().pad.sprint = true;
        await steps(25);
        H().pad.taps.stunt++;
      },
      frame: (t) => {
        if (hit(t, 2.2)) H().pad.taps.alt++;
        if (hit(t, 3.4)) {
          H().pad.move.y = 0;
          H().pad.sprint = false;
        }
        return { speed: 1 };
      },
    },
    {
      name: "bike",
      dur: 5.4,
      setup: async () => {
        H().pad.move.y = 0;
        H().pad.sprint = false;
        const bike = H().cars.find((c) => c.kind === 3 && c.state !== "wreck");
        bike.state = "parked";
        bike.speed = 0;
        T.put([bike.x + 1.5, bike.y, bike.z], bike.yaw, "ground");
        await steps(10);
        H().pad.taps.car++;
        await settle(() => rt().mode === "drive", 3000);
        T.chase = null;
        H().pad.move.y = 1;
        H().pad.sprint = true;
        await steps(10);
      },
      frame: (t) => {
        H().pad.move.x = t > 2.4 && t < 3.4 ? 0.8 : 0;
        // Riding with him: a low tracking angle off his rear quarter, swinging round to the side
        // through the lean, kept out of the walls.
        T.ownCamera();
        const p = P();
        const f = fwd(rt().yaw);
        const r = right(rt().yaw);
        const k = ease(clamp01((t - 2) / 3)) * 0.3;
        const back = lerp(3.4, 1.2, k);
        const off = lerp(1.1, 2.4, k);
        const cam = clearCam([p[0], 1, p[2]], [p[0] - f[0] * back + r[0] * off, lerp(1.35, 0.8, k), p[2] - f[2] * back + r[2] * off]);
        T.shoot(cam, [p[0] + f[0] * 3, 0.95, p[2] + f[2] * 3], 56);
        return { speed: t > 2.4 && t < 3.2 ? 0.5 : 1 };
      },
    },
    {
      name: "poster-walk",
      dur: 4.6,
      setup: async () => {
        H().pad.move.y = 0;
        H().pad.move.x = 0;
        H().pad.sprint = false;
        if (rt().mode === "drive") {
          H().pad.taps.car++;
          await steps(10);
        }
        film().kinematic = true;
        T.ownCamera();
      },
      frame: (t) => {
        // He strolls up to the plaza and stops under the screen; the camera rises over his
        // shoulder until the screen fills the frame.
        const z = lerp(-26, -40, easeOut(t / 2.6));
        T.put([2, 0, z], 0, "ground", [0, 0, t < 2.6 ? -3 : 0]);
        film().pose = t < 2.6 ? null : { weights: {}, pockets: 1, head: { turn: 0, nod: -0.45, tilt: 0 } };
        const k = ease((t - 1.2) / 3.2);
        T.shoot([2.6 + k * 0.6, lerp(1.7, 3.2, k), z + lerp(2.4, 4.5, k)], mix3([2, 1.6, z - 8], POSTER, k), lerp(48, 60, k));
        return { speed: 1, hits: hit(t, 2.8) ? ["reveal"] : [] };
      },
    },
    {
      name: "poster-this",
      dur: 5,
      setup: async () => {
        film().kinematic = true;
        T.ownCamera();
      },
      frame: (t) => {
        const a = [2, 0, -40];
        T.put(a, Math.PI * 0.12, "ground");
        film().pose = t < 0.8 ? { weights: {}, pockets: 1, head: { turn: 0, nod: -0.3, tilt: 0 } } : { weights: {}, pockets: 1, likeThis: t - 0.8 };
        // Front, low: him answering the screen with the same hand. Slow push in.
        const k = ease(t / 5);
        T.shoot([a[0] - 0.5, 0.9, a[2] - lerp(3.6, 2.4, k)], [a[0], 1.5, a[2]], 42);
        return { speed: t > 0.8 && t < 2.2 ? 0.6 : 1, hits: hit(t, 0.8) ? ["slam"] : [] };
      },
    },
    perchShot("perch", 4.4),
    {
      name: "cliffhanger",
      dur: 3.4,
      ui: true,
      setup: async () => {
        T.resetFilm();
        rt().cine.cool = 99;
        // Off the lip: he slides off, the drop opens up.
        H().pad.taps.jump++;
        await settle(() => H().game.getState().fall === "danger", 5000);
        T.ownCamera();
        T.dropAt = P();
      },
      frame: (t) => {
        const p = P();
        T.shoot([p[0] + 3.5, p[1] + 3, p[2] + 3], [p[0], p[1] + 0.5, p[2]], 52);
        if (hit(t, 2.9)) H().suits.chooseSuit("ironman");
        return { speed: 1, hits: hit(t, 0.05) ? ["whoosh"] : [] };
      },
    },
    {
      name: "catch",
      dur: 4.2,
      clean: false,
      bars: 0,
      setup: async () => {
        await settle(() => H().seq.active && H().seq.kind === "iron-catch", 5000);
      },
      frame: () => ({ speed: 1 }),
    },
    endCard("KAMALAN", "No suit. Just style.", "#7fe7ff"),
  ];
})();
