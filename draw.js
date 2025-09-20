/* Magical Drawing Studio - kid friendly drawing board with fun brushes and stickers */
(function(){
  const canvas = document.getElementById('magic-canvas');
  if(!canvas) return;
  const ctx = canvas.getContext('2d');

  // Keep canvas responsive to container (CSS size only; internal res fixed by attributes)
  function fitCanvas() {
    const wrap = canvas.parentElement;
    if (!wrap) return;
    const maxW = wrap.clientWidth;
    const aspect = canvas.height / canvas.width;
    const w = Math.min(900, maxW);
    canvas.style.width = w + 'px';
    canvas.style.height = Math.round(w * aspect) + 'px';
  }
  window.addEventListener('resize', fitCanvas);
  fitCanvas();
  // align guide to main canvas right away
  (function(){ try { const evt = new Event('resize'); window.dispatchEvent(evt); } catch(_) { ensureGuideSize?.(); } })();

  // State
  let drawing = false;
  let lastX = 0, lastY = 0;
  let brush = 'pencil';
  let color = '#ff69b4';
  let size = 12;
  let stickerMode = false;
  let currentSticker = '';
  let isLineMode = false;
  let lineStart = null; // {x,y}
  let previewImage = null; // ImageData snapshot for preview
  let currentX = 0, currentY = 0; // track latest pointer position

  // UI elements
  const colorPicker = document.getElementById('colorPicker');
  const sizeRange = document.getElementById('sizeRange');
  const brushSelect = document.getElementById('brushSelect');
  const clearBtn = document.getElementById('clearBtn');
  const downloadBtn = document.getElementById('downloadBtn');
  const stickerModeOff = document.getElementById('stickerModeOff');
  const swatches = document.querySelectorAll('.swatch');
  const stickers = document.querySelectorAll('.sticker');
  const gridToggle = document.getElementById('gridToggle');
  const gridSizeInput = document.getElementById('gridSize');
  const snapAngleSelect = document.getElementById('snapAngle');
  const snapGridToggle = document.getElementById('snapGrid');
  const gridOverlay = document.getElementById('gridOverlay');
  const guideCanvas = document.getElementById('guide-canvas');
  const gctx = guideCanvas?.getContext('2d');
  const guidePrompt = document.getElementById('guidePrompt');
  const showGuideBtn = document.getElementById('showGuideBtn');
  const clearGuideBtn = document.getElementById('clearGuideBtn');
  const dotSizeInput = document.getElementById('dotSize');
  const guideOpacityInput = document.getElementById('guideOpacity');
  const hintPalette = document.getElementById('hintPalette');

  let gridSize = 40; // px in CSS space; overlay aligns via CSS

  // Canvas helpers
  function setStroke() {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = brush === 'eraser' ? 'destination-out' : 'source-over';
    ctx.lineWidth = size;
    ctx.strokeStyle = (brush === 'rainbow' || brush === 'glitter') ? color : color;
  }

  function drawLine(x1, y1, x2, y2) {
    switch(brush){
      case 'marker':
        ctx.globalAlpha = 0.6;
        break;
      case 'paint':
        ctx.globalAlpha = 1;
        ctx.shadowColor = color;
        ctx.shadowBlur = Math.max(4, size/2);
        break;
      case 'glitter':
        ctx.globalAlpha = 1;
        ctx.shadowColor = color;
        ctx.shadowBlur = size;
        break;
      default:
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
    }

    if (brush === 'rainbow') {
      // draw multiple colored strokes to simulate rainbow
      const colors = ['#ff3b3b','#ffa500','#ffee00','#39d353','#00b3ff','#7c4dff'];
      const offset = size/4;
      colors.forEach((c, i) => {
        ctx.strokeStyle = c;
        ctx.lineWidth = Math.max(1, size - i*1.2);
        ctx.beginPath();
        ctx.moveTo(x1 - offset + i*0.8, y1 - offset + i*0.8);
        ctx.lineTo(x2 - offset + i*0.8, y2 - offset + i*0.8);
        ctx.stroke();
      });
      return;
    }

    // regular stroke
    ctx.strokeStyle = brush === 'eraser' ? 'rgba(0,0,0,1)' : color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    if (brush === 'glitter') {
      // sprinkle sparkles along the line
      const dx = x2 - x1, dy = y2 - y1;
      const dist = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.floor(dist / 8));
      for (let i=0; i<steps; i++) {
        const t = i/steps;
        const sx = x1 + dx*t + (Math.random()-0.5)*size*0.6;
        const sy = y1 + dy*t + (Math.random()-0.5)*size*0.6;
        ctx.save();
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.8;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1, size*0.2*Math.random()+0.5), 0, Math.PI*2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  function getPos(e){
    const rect = canvas.getBoundingClientRect();
    if (e.touches && e.touches.length) e = e.touches[0];
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  // Snapping helpers
  function snapToGrid(pt){
    if (!snapGridToggle?.checked) return pt;
    const gx = Math.round(pt.x / gridUnit()) * gridUnit();
    const gy = Math.round(pt.y / gridUnit()) * gridUnit();
    return { x: gx, y: gy };
  }
  function gridUnit(){
    // Convert CSS pixel gridSize to canvas internal pixels
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    return gridSize * scaleX;
  }
  function snapAngleFrom(start, end){
    const snapDeg = parseInt(snapAngleSelect?.value||'0', 10) || 0;
    if (!snapDeg) return end;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 0.0001;
    const angle = Math.atan2(dy, dx); // radians
    // snap angle to nearest multiple of snapDeg
    const step = (snapDeg * Math.PI) / 180;
    const snappedAngle = Math.round(angle / step) * step;
    return { x: start.x + Math.cos(snappedAngle) * len, y: start.y + Math.sin(snappedAngle) * len };
  }

  function start(e){
    if (stickerMode) {
      const {x, y} = getPos(e);
      placeSticker(x, y);
      return;
    }
    drawing = true;
    const {x, y} = getPos(e);
  lastX = x; lastY = y;
  currentX = x; currentY = y;
    if (isLineMode) {
      lineStart = {x, y};
      // take a snapshot for clean preview
      try { previewImage = ctx.getImageData(0, 0, canvas.width, canvas.height); } catch(_) { previewImage = null; }
    }
  }
  function move(e){
    if (!drawing) return;
    const {x, y} = getPos(e);
    currentX = x; currentY = y;
    if (isLineMode && lineStart) {
      // restore snapshot
      if (previewImage) ctx.putImageData(previewImage, 0, 0);
      // draw preview line
      setStroke();
      ctx.save();
      // Make preview slightly translucent for feedback
      ctx.globalAlpha = 0.9;
      let endPt = {x, y};
      endPt = snapAngleFrom(lineStart, endPt);
      endPt = snapToGrid(endPt);
      drawLine(lineStart.x, lineStart.y, endPt.x, endPt.y);
      ctx.restore();
      e.preventDefault();
      return;
    }
    setStroke();
    drawLine(lastX, lastY, x, y);
    lastX = x; lastY = y;
    e.preventDefault();
  }
  function end(){
    if (isLineMode && lineStart) {
      // final commit – draw the line once more from start to last position
      let endPos = {x: currentX, y: currentY};
      endPos = snapAngleFrom(lineStart, endPos);
      endPos = snapToGrid(endPos);
      if (previewImage) ctx.putImageData(previewImage, 0, 0);
      setStroke();
      drawLine(lineStart.x, lineStart.y, endPos.x, endPos.y);
      lineStart = null;
      previewImage = null;
    }
    drawing = false;
  }

  // Stickers
  function placeSticker(x, y){
    if (!currentSticker) return;
    const fontSize = Math.max(24, size*3);
    ctx.save();
    ctx.font = `${fontSize}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.25)';
    ctx.shadowBlur = 6;
    ctx.fillText(currentSticker, x, y);
    ctx.restore();
  }

  // Wire canvas events (mouse + touch)
  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);
  canvas.addEventListener('touchstart', (e)=>{ start(e); e.preventDefault(); });
  canvas.addEventListener('touchmove', move, { passive: false });
  canvas.addEventListener('touchend', end);

  // UI wiring
  colorPicker?.addEventListener('input', (e)=>{
    color = e.target.value;
  });
  swatches.forEach(btn=>{
    btn.addEventListener('click', ()=>{
      color = btn.getAttribute('data-color');
      if (colorPicker) colorPicker.value = color;
    });
  });
  sizeRange?.addEventListener('input', (e)=>{
    size = Number(e.target.value);
  });
  brushSelect?.addEventListener('change', (e)=>{
    brush = e.target.value;
    stickerMode = false;
    currentSticker = '';
    isLineMode = (brush === 'line');
  });

  // Grid UI wiring
  function updateGridOverlay(){
    if (!gridOverlay) return;
    gridOverlay.style.display = gridToggle?.checked ? 'block' : 'none';
    gridSize = Math.max(10, Math.min(200, parseInt(gridSizeInput?.value||'40', 10) || 40));
    gridOverlay.style.backgroundSize = `${gridSize}px ${gridSize}px`;
  }
  gridToggle?.addEventListener('change', updateGridOverlay);
  gridSizeInput?.addEventListener('input', updateGridOverlay);
  updateGridOverlay();

  // ===== Learn to Draw: dotted guides =====
  function clearGuide(){
    if (!gctx || !guideCanvas) return;
    gctx.clearRect(0,0,guideCanvas.width, guideCanvas.height);
    if (hintPalette) hintPalette.innerHTML = '';
  }

  function setGuideOpacity(){
    if (!guideOpacityInput || !guideCanvas) return;
    guideCanvas.style.opacity = String(guideOpacityInput.value || '0.6');
  }

  function setHintPalette(colors){
    if (!hintPalette) return;
    hintPalette.innerHTML = '';
    (colors||[]).forEach(c => {
      const el = document.createElement('div');
      el.className = 'hint';
      el.style.background = c;
      el.title = c;
      el.addEventListener('click', ()=>{
        // apply to current color and brush color picker if present
        const cp = document.getElementById('colorPicker');
        if (cp) cp.value = c;
        color = c;
      });
      hintPalette.appendChild(el);
    });
  }

  function ensureGuideSize(){
    if (!guideCanvas) return;
    // keep same internal resolution as main canvas
    guideCanvas.width = canvas.width;
    guideCanvas.height = canvas.height;
    // align CSS size with main canvas style size
    guideCanvas.style.width = canvas.style.width;
    guideCanvas.style.height = canvas.style.height;
  }

  function drawDotted(points, opts){
    if (!gctx) return;
    const r = Math.max(1, Number(dotSizeInput?.value || 6));
    gctx.save();
    gctx.fillStyle = opts?.color || 'rgba(0,0,0,0.6)';
    gctx.lineWidth = Math.max(1, Math.floor(r*0.35));
    gctx.strokeStyle = 'rgba(255,255,255,0.9)';
    for (const p of points){
      gctx.beginPath();
      gctx.arc(p.x, p.y, r, 0, Math.PI*2);
      gctx.fill();
      gctx.stroke();
    }
    gctx.restore();
  }

  // Simple guide templates (normalized to canvas size)
  function templateHeart(){
    const pts = [];
    const w = canvas.width, h = canvas.height;
    const cx = w*0.5, cy = h*0.45; const scale = Math.min(w,h)*0.25;
    for(let t=0; t<Math.PI*2; t+=0.18){
      const x = cx + scale*16*Math.pow(Math.sin(t),3)/16;
      const y = cy - scale*(13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t))/16;
      pts.push({x,y});
    }
    return {points: pts, colors: ['#ff4d6d']};
  }
  function templateStar(){
    const pts = [];
    const w = canvas.width, h = canvas.height;
    const cx = w*0.5, cy = h*0.45; const R = Math.min(w,h)*0.28; const r = R*0.4;
    for(let i=0;i<10;i++){
      const a = (-Math.PI/2) + i*(Math.PI/5);
      const radius = (i%2===0)?R:r;
      pts.push({x: cx + radius*Math.cos(a), y: cy + radius*Math.sin(a)});
    }
    return {points: pts, colors: ['#ffd43b']};
  }
  function templateRainbow(){
    const pts = [];
    const w = canvas.width, h = canvas.height; const cx = w*0.5, cy = h*0.75; const R = Math.min(w,h)*0.35;
    for(let a=Math.PI; a>=0; a-=0.1){ pts.push({x: cx + R*Math.cos(a), y: cy + R*Math.sin(a)}); }
    return {points: pts, colors: ['#ff3b3b','#ffa500','#ffee00','#39d353','#00b3ff','#7c4dff']};
  }
  function templateFlower(){
    const pts = [];
    const w = canvas.width, h = canvas.height; const cx = w*0.5, cy = h*0.5; const R = Math.min(w,h)*0.25;
    for(let t=0;t<Math.PI*2;t+=0.15){
      const r = R*(1+0.4*Math.sin(6*t));
      pts.push({x: cx + r*Math.cos(t), y: cy + r*Math.sin(t)});
    }
    return {points: pts, colors: ['#ff69b4','#ffb6c1','#fca3cc']};
  }
  function templateCat(){
    const pts = [];
    const w = canvas.width, h = canvas.height; const cx = w*0.5, cy = h*0.52; const R = Math.min(w,h)*0.22;
    // face circle
    for(let a=0;a<Math.PI*2;a+=0.12) pts.push({x: cx+R*Math.cos(a), y: cy+R*Math.sin(a)});
    // ears
    pts.push({x: cx-R*0.4, y: cy-R*0.7});
    pts.push({x: cx-R*0.15, y: cy-R*1.0});
    pts.push({x: cx+R*0.15, y: cy-R*1.0});
    pts.push({x: cx+R*0.4, y: cy-R*0.7});
    return {points: pts, colors: ['#333','#ff69b4']};
  }
  function templateUnicorn(){
    const pts = [];
    const w = canvas.width, h = canvas.height; const cx = w*0.5, cy = h*0.55; const R = Math.min(w,h)*0.22;
    // head circle
    for(let a=0;a<Math.PI*2;a+=0.12) pts.push({x: cx+R*Math.cos(a), y: cy+R*Math.sin(a)});
    // horn line
    pts.push({x: cx+R*0.2, y: cy-R*1.0});
    pts.push({x: cx+R*0.4, y: cy-R*0.2});
    return {points: pts, colors: ['#ff69b4','#7c4dff','#00c2ff']};
  }
  function templateDragon(){
    const pts = [];
    const w = canvas.width, h = canvas.height; const cx = w*0.5, cy = h*0.55; const R = Math.min(w,h)*0.25;
    for(let t=0;t<Math.PI*2;t+=0.1){ const r = R*(1+0.2*Math.sin(4*t)); pts.push({x: cx+r*Math.cos(t), y: cy+r*Math.sin(t)}); }
    return {points: pts, colors: ['#39d353','#00a86b','#006400']};
  }

  function pickTemplate(prompt){
    const p = (prompt||'').toLowerCase();
    if (p.includes('heart')) return templateHeart();
    if (p.includes('star')) return templateStar();
    if (p.includes('rainbow')) return templateRainbow();
    if (p.includes('flower')) return templateFlower();
    if (p.includes('cat') || p.includes('kitten')) return templateCat();
    if (p.includes('unicorn')) return templateUnicorn();
    if (p.includes('dragon')) return templateDragon();
    // default simple smile
    const pts = [];
    const w = canvas.width, h = canvas.height; const cx = w*0.5, cy = h*0.5, R = Math.min(w,h)*0.25;
    for(let a=0;a<Math.PI*2;a+=0.12) pts.push({x: cx+R*Math.cos(a), y: cy+R*Math.sin(a)});
    for(let a=Math.PI*0.1; a<Math.PI-0.1; a+=0.12) pts.push({x: cx+R*0.6*Math.cos(a), y: cy+R*0.4*Math.sin(a)+R*0.2});
    return {points: pts, colors: ['#ffaa00']};
  }

  function renderGuide(){
    if (!gctx || !guideCanvas) return;
    ensureGuideSize();
    clearGuide();
    const tmpl = pickTemplate(guidePrompt?.value || '');
    // distribute colors across dots if multiple
    const colors = tmpl.colors || ['rgba(0,0,0,0.5)'];
    const pts = tmpl.points || [];
    if (!pts.length) return;
    setHintPalette(colors);
    const chunk = Math.max(1, Math.floor(pts.length / colors.length));
    for (let i=0; i<pts.length; i+=chunk){
      const slice = pts.slice(i, i+chunk);
      const col = colors[(i/chunk)|0] || colors[0];
      drawDotted(slice, {color: col});
    }
    setGuideOpacity();
  }

  showGuideBtn?.addEventListener('click', renderGuide);
  clearGuideBtn?.addEventListener('click', clearGuide);
  dotSizeInput?.addEventListener('input', renderGuide);
  guideOpacityInput?.addEventListener('input', setGuideOpacity);
  // keep overlay aligned on resize
  window.addEventListener('resize', ()=>{ ensureGuideSize(); });

  clearBtn?.addEventListener('click', ()=>{
    const prev = ctx.getTransform?.();
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if (prev && ctx.setTransform) ctx.setTransform(prev);
  });

  downloadBtn?.addEventListener('click', ()=>{
    // Add a tiny sparkle animation overlay flash for fun
    flashSparkles();
    const link = document.createElement('a');
    const ts = new Date().toISOString().replace(/[:.]/g,'-');
    link.download = `magical-drawing-${ts}.png`;
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  });

  stickers.forEach(s=>{
    s.addEventListener('click', ()=>{
      stickerMode = true;
      currentSticker = s.getAttribute('data-sticker');
    });
  });
  stickerModeOff?.addEventListener('click', ()=>{
    stickerMode = false; currentSticker = '';
  });

  // (Removed glitter cursor trail to avoid stray dots while drawing.)

  function flashSparkles(){
    const overlay = document.createElement('div');
    overlay.className = 'download-sparkle';
    const wrap = canvas.parentElement || document.body;
    wrap.appendChild(overlay);
    setTimeout(()=>overlay.remove(), 800);
  }
})();
