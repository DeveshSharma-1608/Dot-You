(() => {
  const canvas = document.getElementById("dotCanvas");
  const ctx = canvas.getContext("2d", { alpha: false });

  // UI elements
  const topbar = document.getElementById("topbar");
  const studioPanel = document.getElementById("studioPanel");
  const togglePanelBtn = document.getElementById("togglePanelBtn");
  const hideUiBtn = document.getElementById("hideUiBtn");
  const showUiBtn = document.getElementById("showUiBtn");
  const dotCountTag = document.getElementById("dotCountTag");
  const reformBtn = document.getElementById("reformBtn");
  const motionBtn = document.getElementById("motionBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  const resetImgBtn = document.getElementById("resetImgBtn");
  const imageInput = document.getElementById("imageInput");
  const dropOverlay = document.getElementById("dropOverlay");

  const colorModeGroup = document.getElementById("colorModeGroup");
  const densitySlider = document.getElementById("densitySlider");
  const sizeSlider = document.getElementById("sizeSlider");
  const glowSlider = document.getElementById("glowSlider");
  const edgeSlider = document.getElementById("edgeSlider");

  const densityVal = document.getElementById("densityVal");
  const sizeVal = document.getElementById("sizeVal");
  const glowVal = document.getElementById("glowVal");
  const edgeVal = document.getElementById("edgeVal");

  let width = 0;
  let height = 0;
  let dpr = 1;
  let particles = [];
  let bgDots = [];
  let loadedImage = null;
  let ambientDrift = true;
  let time = 0;

  const settings = {
    colorMode: "true", // "true" | "white" | "neon"
    density: 2,        // 1 = Standard, 2 = High, 3 = Ultra
    dotSize: 1.0,
    glow: 0.7,
    edgeBlend: 0.08,
  };

  const pointer = {
    x: -9999,
    y: -9999,
    active: false,
    radius: 85,
    force: 2.4,
  };

  // Cache circular dot sprites keyed by quantized RGB
  const spriteCache = new Map();
  const spriteSize = 32;
  const half = spriteSize / 2;

  function getColorSprite(r, g, b) {
    const qr = Math.min(255, Math.round(r / 12) * 12);
    const qg = Math.min(255, Math.round(g / 12) * 12);
    const qb = Math.min(255, Math.round(b / 12) * 12);
    const key = (qr << 16) | (qg << 8) | qb;

    let sc = spriteCache.get(key);
    if (sc) return sc;

    sc = document.createElement("canvas");
    sc.width = spriteSize;
    sc.height = spriteSize;
    const sCtx = sc.getContext("2d");

    const glowFactor = settings.glow;
    const coreStop = glowFactor <= 0.15 ? 0.56 : 0.28;
    const haloAlpha = Math.min(0.85, glowFactor * 0.42);
    const outerAlpha = Math.min(0.25, glowFactor * 0.11);

    const grad = sCtx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, `rgba(${qr}, ${qg}, ${qb}, 1.0)`);
    grad.addColorStop(coreStop, `rgba(${qr}, ${qg}, ${qb}, 0.96)`);
    grad.addColorStop(0.62, `rgba(${qr}, ${qg}, ${qb}, ${haloAlpha.toFixed(3)})`);
    grad.addColorStop(0.84, `rgba(${qr}, ${qg}, ${qb}, ${outerAlpha.toFixed(3)})`);
    grad.addColorStop(1.0, `rgba(${qr}, ${qg}, ${qb}, 0.0)`);
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, spriteSize, spriteSize);

    spriteCache.set(key, sc);
    return sc;
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [
      Math.round(hue2rgb(h + 1 / 3) * 255),
      Math.round(hue2rgb(h) * 255),
      Math.round(hue2rgb(h - 1 / 3) * 255),
    ];
  }

  function rgbToHue(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (d < 0.04) return -1;
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return (h * 60) % 360;
  }

  function buildBackgroundDots() {
    const count = Math.min(1200, Math.max(450, Math.round((width * height) / 1400)));
    bgDots = [];
    for (let i = 0; i < count; i++) {
      bgDots.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.16,
        vy: (Math.random() - 0.5) * 0.16,
        radius: 0.35 + Math.random() * 0.8,
        alpha: 0.06 + Math.random() * 0.28,
        phase: Math.random() * Math.PI * 2,
        twinkleSpeed: 0.7 + Math.random() * 1.8,
      });
    }
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    buildBackgroundDots();
    if (loadedImage) {
      buildParticlesFromImage(loadedImage, false);
    }
  }

  function buildParticlesFromImage(img, scatterStart = true) {
    const padding = Math.min(width, height) * 0.06;
    const availW = Math.max(120, width - padding * 2);
    const availH = Math.max(120, height - padding * 2);
    const imgAspect = img.width / img.height;
    const viewAspect = availW / availH;

    let drawW, drawH;
    if (imgAspect > viewAspect) {
      drawW = availW;
      drawH = availW / imgAspect;
    } else {
      drawH = availH;
      drawW = availH * imgAspect;
    }

    const offsetX = (width - drawW) * 0.5;
    const offsetY = (height - drawH) * 0.5;

    const densityConfigs = {
      1: { grid: 145, max: 14000 },
      2: { grid: 245, max: 32000 },
      3: { grid: 340, max: 48000 },
    };
    const cfg = densityConfigs[settings.density] || densityConfigs[2];

    const targetGrid = cfg.grid;
    const sampleW = imgAspect >= 1 ? targetGrid : Math.round(targetGrid * imgAspect);
    const sampleH = imgAspect >= 1 ? Math.round(targetGrid / imgAspect) : targetGrid;
    const stepX = drawW / sampleW;
    const stepY = drawH / sampleH;

    const off = document.createElement("canvas");
    off.width = sampleW;
    off.height = sampleH;
    const oCtx = off.getContext("2d", { willReadFrequently: true });
    oCtx.drawImage(img, 0, 0, sampleW, sampleH);

    const { data } = oCtx.getImageData(0, 0, sampleW, sampleH);
    const total = sampleW * sampleH;
    const lum = new Float32Array(total);

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const a = data[idx + 3] / 255;
      lum[i] = ((0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255) * a;
    }

    const nextTargets = [];
    const maxParticles = cfg.max;
    const blendMargin = settings.edgeBlend;

    for (let y = 1; y < sampleH - 1; y++) {
      for (let x = 1; x < sampleW - 1; x++) {
        const i = y * sampleW + x;
        const l = lum[i];

        // 3x3 local contrast for crisp hair strands & fine texture even in dark areas
        let localSum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const row = (y + dy) * sampleW;
          for (let dx = -1; dx <= 1; dx++) {
            localSum += lum[row + x + dx];
          }
        }
        const localAvg = localSum / 9;
        const localDetail = Math.min(1, Math.abs(l - localAvg) * 6.0);

        // Sobel edge detection
        const gx =
          -lum[(y - 1) * sampleW + (x - 1)] -
          2 * lum[y * sampleW + (x - 1)] -
          lum[(y + 1) * sampleW + (x - 1)] +
          lum[(y - 1) * sampleW + (x + 1)] +
          2 * lum[y * sampleW + (x + 1)] +
          lum[(y + 1) * sampleW + (x + 1)];
        const gy =
          -lum[(y - 1) * sampleW + (x - 1)] -
          2 * lum[(y - 1) * sampleW + x] -
          lum[(y - 1) * sampleW + (x + 1)] +
          lum[(y + 1) * sampleW + (x - 1)] +
          2 * lum[(y + 1) * sampleW + x] +
          lum[(y + 1) * sampleW + (x + 1)];
        const edge = Math.min(1, Math.hypot(gx, gy) * 0.65);

        // Lifted gamma ensures complete image coverage including darker foliage/hair/rocks
        const liftedLum = Math.pow(l, 0.72);
        const importance = Math.min(1, liftedLum * 0.72 + edge * 0.65 + localDetail * 0.75);

        // Gentle edge blend if enabled
        let edgeFade = 1;
        if (blendMargin > 0.005) {
          const mx = Math.min(x, sampleW - 1 - x) / (sampleW * blendMargin);
          const my = Math.min(y, sampleH - 1 - y) / (sampleH * blendMargin);
          const edgeRatio = Math.max(0, Math.min(1, Math.min(mx, my)));
          edgeFade = edgeRatio * edgeRatio * (3 - 2 * edgeRatio);
          if (edgeFade < 0.02) continue;
        }

        // Only skip truly empty/black pixels
        if (importance < 0.04) continue;

        const spawnProb = Math.min(1, (0.42 + importance * 0.72) * edgeFade);
        if (Math.random() > spawnProb) continue;

        const idx = i * 4;
        let r = data[idx];
        let g = data[idx + 1];
        let b = data[idx + 2];

        if (settings.colorMode === "white") {
          const w = Math.min(255, Math.round(145 + liftedLum * 110));
          r = w;
          g = w;
          b = w;
        } else if (settings.colorMode === "neon") {
          const rawHue = rgbToHue(r, g, b);
          let cyberHue = rawHue;
          if (rawHue < 0) {
            cyberHue = (200 + (x / sampleW) * 75 + (y / sampleH) * 45) % 360;
          } else if (rawHue >= 65 && rawHue <= 155) {
            cyberHue = 145 + ((rawHue - 65) / 90) * 55;
          } else if (rawHue < 55 || rawHue > 320) {
            cyberHue = l < 0.35 ? 275 + (rawHue % 45) : (rawHue + 335) % 360;
          }
          [r, g, b] = hslToRgb(cyberHue, 0.95, 0.56 + liftedLum * 0.2);
        } else {
          // Original pixel colors: compensate for black gaps between dots so skin tones
          // and natural highlights stay bright and true instead of looking muddy/dark.
          const brightnessBoost = l < 0.25 ? 1.5 : 1.18;
          r = Math.min(255, r * brightnessBoost + 18);
          g = Math.min(255, g * brightnessBoost + 14);
          b = Math.min(255, b * brightnessBoost + 12);
        }

        const sprite = getColorSprite(r, g, b);

        // Organic uneven spread
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.pow(Math.random(), 0.72) * stepX * 1.25;
        const tx = offsetX + (x + 0.5) * stepX + Math.cos(angle) * dist;
        const ty = offsetY + (y + 0.5) * stepY + Math.sin(angle) * dist;

        const sizeRoll = Math.random();
        const radius =
          sizeRoll < 0.74
            ? 0.62 + importance * 0.65
            : sizeRoll < 0.95
              ? 1.0 + importance * 0.85
              : 1.45 + importance * 0.95;

        const alpha = Math.min(1.0, (0.58 + importance * 0.42) * edgeFade);
        nextTargets.push({ tx, ty, radius, alpha, sprite });
      }
    }

    if (nextTargets.length > maxParticles) {
      const keepRatio = maxParticles / nextTargets.length;
      const filtered = [];
      for (let i = 0; i < nextTargets.length; i++) {
        if (Math.random() <= keepRatio) filtered.push(nextTargets[i]);
      }
      nextTargets.length = 0;
      nextTargets.push(...filtered);
    }

    dotCountTag.textContent = `${nextTargets.length.toLocaleString()} dots`;

    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxRadius = Math.hypot(cx, cy) || 1;

    function getEdgePoint(tx, ty) {
      const dx = tx - cx;
      const dy = ty - cy;
      const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const margin = 12 + Math.random() * 28;

      const txEdge = cos > 0 ? (width + margin - cx) / cos : cos < 0 ? (-margin - cx) / cos : Infinity;
      const tyEdge = sin > 0 ? (height + margin - cy) / sin : sin < 0 ? (-margin - cy) / sin : Infinity;
      const rayDist = Math.min(Math.abs(txEdge), Math.abs(tyEdge));
      return {
        x: cx + cos * rayDist,
        y: cy + sin * rayDist,
      };
    }

    if (scatterStart) {
      particles = nextTargets.map((t) => {
        const dx = t.tx - cx;
        const dy = t.ty - cy;
        const distNorm = Math.min(1, Math.hypot(dx, dy) / maxRadius);
        const edge = getEdgePoint(t.tx, t.ty);
        return {
          x: edge.x,
          y: edge.y,
          startX: edge.x,
          startY: edge.y,
          vx: 0,
          vy: 0,
          tx: t.tx,
          ty: t.ty,
          radius: t.radius,
          alpha: t.alpha,
          sprite: t.sprite,
          phase: Math.random() * Math.PI * 2,
          freq: 0.25 + Math.random() * 0.4,
          orbit: 0.2 + Math.random() * 0.35,
          spring: 0.045,
          friction: 0.86,
          startTime: time,
          delay: (1 - distNorm) * 0.35 + Math.random() * 0.45,
          travelDuration: 1.85 + Math.random() * 0.65,
          fadeInOnArrive: true,
          settled: false,
        };
      });
      return;
    }

    // Slider/style/resize updates: update cleanly in place
    particles = nextTargets.map((t) => ({
      x: t.tx,
      y: t.ty,
      startX: t.tx,
      startY: t.ty,
      vx: 0,
      vy: 0,
      tx: t.tx,
      ty: t.ty,
      radius: t.radius,
      alpha: t.alpha,
      sprite: t.sprite,
      phase: Math.random() * Math.PI * 2,
      freq: 0.25 + Math.random() * 0.4,
      orbit: 0.2 + Math.random() * 0.35,
      spring: 0.045,
      friction: 0.86,
      startTime: time,
      delay: 0,
      travelDuration: 0,
      fadeInOnArrive: false,
      settled: true,
    }));
  }

  function animate() {
    time += 0.016;

    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);

    // Subtle background starlight micro-dots
    ctx.fillStyle = "#ffffff";
    for (let i = 0; i < bgDots.length; i++) {
      const d = bgDots[i];
      if (ambientDrift) {
        d.x += d.vx;
        d.y += d.vy;
        if (d.x < 0) d.x += width;
        else if (d.x > width) d.x -= width;
        if (d.y < 0) d.y += height;
        else if (d.y > height) d.y -= height;
      }
      const bgTwinkle = 0.65 + 0.35 * Math.sin(time * d.twinkleSpeed + d.phase);
      ctx.globalAlpha = d.alpha * bgTwinkle;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    const pr = pointer.radius;
    const prSq = pr * pr;
    const sizeScale = settings.dotSize * (2.3 + settings.glow * 1.15);

    ctx.globalCompositeOperation = settings.glow >= 1.1 ? "lighter" : "source-over";

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];

      let targetX = p.tx;
      let targetY = p.ty;
      if (ambientDrift) {
        const flowX = Math.sin(p.ty * 0.012 + time * 0.75) * 0.55;
        const flowY = Math.cos(p.tx * 0.012 - time * 0.65) * 0.55;
        const wave = time * p.freq + p.phase;
        targetX += flowX + Math.cos(wave) * p.orbit;
        targetY += flowY + Math.sin(wave * 1.08) * p.orbit;
      }

      let fadeIn = 1;
      if (!p.settled) {
        const travelAge = time - p.startTime - p.delay;
        if (travelAge <= 0) continue;

        const u = Math.min(1, travelAge / p.travelDuration);
        // Silky sine ease-in-out: leaves the edge gently, glides smoothly, settles softly
        const ease = 0.5 - 0.5 * Math.cos(Math.PI * u);

        p.x = p.startX + (targetX - p.startX) * ease;
        p.y = p.startY + (targetY - p.startY) * ease;
        fadeIn = p.fadeInOnArrive ? Math.min(1, u * u * 1.6) : 1;

        if (u >= 1) {
          p.settled = true;
        }
      } else {
        p.vx += (targetX - p.x) * p.spring;
        p.vy += (targetY - p.y) * p.spring;

        if (pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < prSq && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / pr;
            const push = falloff * falloff * pointer.force;
            p.vx += (dx / dist) * push;
            p.vy += (dy / dist) * push;
          }
        }

        p.vx *= p.friction;
        p.vy *= p.friction;
        p.x += p.vx;
        p.y += p.vy;
      }

      const twinkle = ambientDrift ? 0.92 + 0.08 * Math.sin(time * 1.4 + p.phase) : 1;
      const glowSize = p.radius * sizeScale;

      ctx.globalAlpha = Math.min(0.96, p.alpha * twinkle * fadeIn);
      ctx.drawImage(
        p.sprite,
        p.x - glowSize * 0.5,
        p.y - glowSize * 0.5,
        glowSize,
        glowSize
      );
    }

    ctx.globalAlpha = 1;
    requestAnimationFrame(animate);
  }

  function loadImageSource(src, scatter = true) {
    const img = new Image();
    img.onload = () => {
      loadedImage = img;
      buildParticlesFromImage(img, scatter);
    };
    img.src = src;
  }

  function loadDefaultImage(scatter = true) {
    if (window.DOT_ART_IMAGE_DATA) {
      loadImageSource(window.DOT_ART_IMAGE_DATA, scatter);
    } else {
      loadImageSource("source.jpg", scatter);
    }
  }

  function loadImageFile(file) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (ev.target && typeof ev.target.result === "string") {
        loadImageSource(ev.target.result, true);
      }
    };
    reader.readAsDataURL(file);
  }

  // Pointer & touch interaction
  window.addEventListener("mousemove", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  });

  window.addEventListener("mouseleave", () => {
    pointer.active = false;
  });

  window.addEventListener("click", (e) => {
    if (e.target.closest("#studioPanel, #topbar, #showUiBtn")) return;
    if (loadedImage) buildParticlesFromImage(loadedImage, true);
  });

  window.addEventListener(
    "touchstart",
    (e) => {
      if (e.target.closest("#studioPanel, #topbar, #showUiBtn")) return;
      const touch = e.touches[0];
      if (touch) {
        pointer.x = touch.clientX;
        pointer.y = touch.clientY;
        pointer.active = true;
      }
    },
    { passive: true }
  );

  window.addEventListener(
    "touchmove",
    (e) => {
      const touch = e.touches[0];
      if (touch) {
        pointer.x = touch.clientX;
        pointer.y = touch.clientY;
        pointer.active = true;
      }
    },
    { passive: true }
  );

  window.addEventListener("touchend", () => {
    pointer.active = false;
  });

  window.addEventListener("resize", resize);

  // Studio UI interactions
  togglePanelBtn.addEventListener("click", () => {
    studioPanel.classList.toggle("collapsed");
  });

  function setUiHidden(hidden) {
    topbar.classList.toggle("hidden-ui", hidden);
    studioPanel.classList.toggle("hidden-ui", hidden);
    showUiBtn.classList.toggle("hidden", !hidden);
  }

  hideUiBtn.addEventListener("click", () => setUiHidden(true));
  showUiBtn.addEventListener("click", () => setUiHidden(false));
  window.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() === "h" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      setUiHidden(!topbar.classList.contains("hidden-ui"));
    }
  });

  colorModeGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    settings.colorMode = btn.dataset.mode;
    colorModeGroup.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    spriteCache.clear();
    if (loadedImage) buildParticlesFromImage(loadedImage, false);
  });

  densitySlider.addEventListener("input", () => {
    settings.density = Number(densitySlider.value);
    const labels = { 1: "Standard", 2: "High", 3: "Ultra" };
    densityVal.textContent = labels[settings.density] || "High";
    if (loadedImage) buildParticlesFromImage(loadedImage, false);
  });

  sizeSlider.addEventListener("input", () => {
    settings.dotSize = Number(sizeSlider.value);
    sizeVal.textContent = `${settings.dotSize.toFixed(1)}x`;
  });

  glowSlider.addEventListener("input", () => {
    settings.glow = Number(glowSlider.value);
    glowVal.textContent =
      settings.glow <= 0.2 ? "Minimal" : settings.glow <= 0.9 ? "Subtle" : "Strong";
    spriteCache.clear();
    if (loadedImage) buildParticlesFromImage(loadedImage, false);
  });

  edgeSlider.addEventListener("input", () => {
    const pct = Number(edgeSlider.value);
    settings.edgeBlend = pct / 100;
    edgeVal.textContent = `${pct}%`;
    if (loadedImage) buildParticlesFromImage(loadedImage, false);
  });

  reformBtn.addEventListener("click", () => {
    if (loadedImage) {
      buildParticlesFromImage(loadedImage, true);
    }
  });

  motionBtn.addEventListener("click", () => {
    ambientDrift = !ambientDrift;
    motionBtn.textContent = ambientDrift ? "Drift: On" : "Drift: Off";
  });

  downloadBtn.addEventListener("click", () => {
    const link = document.createElement("a");
    link.download = "lumina-dot-art.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  });

  resetImgBtn.addEventListener("click", () => loadDefaultImage(true));

  imageInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    loadImageFile(file);
    imageInput.value = "";
  });

  // Drag-and-drop support
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.add("visible");
  });
  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });
  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.remove("visible");
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.remove("visible");
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    loadImageFile(file);
  });

  // Initialize
  resize();
  loadDefaultImage(true);
  requestAnimationFrame(animate);
})();
