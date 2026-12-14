export function createPipController({
  state,
  syncVideoElementState,
  updateYtTimeDom,
  saveYtPlaybackProgress,
  scheduleSaveState,
  toggleTheater,
}) {
  function pipWidthLimits() {
    const maxW = Math.max(360, Math.min(1080, Math.round(window.innerWidth * 0.84)));
    return { min: 240, max: maxW };
  }

  function clampPipWidth(val) {
    const { min, max } = pipWidthLimits();
    return Math.max(min, Math.min(max, Math.round(Number(val) || 296)));
  }

  function pipCornerCoords(corner) {
    const pip = document.getElementById("sp-mini-pip");
    const w = clampPipWidth(state.pipWidth || (pip && pip.offsetWidth) || 296);
    const h = Math.round((w * 9) / 16);
    const rail = document.getElementById("rail");
    const topBar = document.getElementById("top-bar");
    const bottomBar = document.getElementById("bar-slim");
    const leftPad = (rail ? rail.offsetWidth : 60) + 14;
    const rightMax = window.innerWidth - w - 14;
    const topPad = (topBar && !topBar.classList.contains("hidden") ? topBar.offsetHeight : 0) + 14;
    const bottomMax = window.innerHeight - h - (bottomBar && !bottomBar.classList.contains("hidden") ? bottomBar.offsetHeight : 0) - 14;
    const map = {
      tl: { left: leftPad, top: topPad },
      tr: { left: Math.max(leftPad, rightMax), top: topPad },
      bl: { left: leftPad, top: Math.max(topPad, bottomMax) },
      br: { left: Math.max(leftPad, rightMax), top: Math.max(topPad, bottomMax) },
    };
    return map[corner] || map.br;
  }

  function applyPipSizeClasses(pip, w) {
    if (!pip) return;
    pip.classList.toggle("compact", w < 290);
    pip.classList.toggle("large", w >= 460);
    pip.classList.toggle("xlarge", w >= 720);
  }

  function positionMiniPipCorner(animate = false) {
    const pip = document.getElementById("sp-mini-pip");
    if (!pip) return;
    if (!animate) pip.classList.add("no-anim");
    const w = clampPipWidth(state.pipWidth || 296);
    const h = Math.round((w * 9) / 16);
    pip.style.width = `${w}px`;
    pip.style.height = `${h}px`;
    applyPipSizeClasses(pip, w);
    const pt = pipCornerCoords(state.pipCorner || "br");
    pip.style.left = `${pt.left}px`;
    pip.style.top = `${pt.top}px`;
    pip.dataset.corner = state.pipCorner || "br";
    if (!animate) {
      void pip.offsetWidth;
      pip.classList.remove("no-anim");
    }
  }

  function updatePipPeekVisibility() {
    const peek = document.getElementById("sp-pip-peek");
    const bar = document.getElementById("bar-slim");
    if (!peek) return;
    const barVisible = bar && !bar.classList.contains("hidden");
    const inVideoPlayer = state.playerOpen && state.playerKind !== "music";
    const show = Boolean(state.lastClosedVideo && !state.playingVideo && !inVideoPlayer && !state.fullscreen && !barVisible);
    peek.classList.toggle("hidden", !show);
    const lbl = document.getElementById("pip-peek-label");
    if (lbl && state.lastClosedVideo) {
      lbl.textContent = state.lastClosedVideo.author || state.lastClosedVideo.login || state.lastClosedVideo.title || "Reabrir";
    }
  }

  function updateMiniPipVisibility() {
    const pip = document.getElementById("sp-mini-pip");
    const pipStage = document.getElementById("sp-mini-pip-stage");
    const vid = pipStage && pipStage.querySelector("#sp-live-video");
    if (!pip) return;
    const inVideoPlayer = state.playerOpen && state.playerKind !== "music";
    const show = Boolean(!inVideoPlayer && !state.fullscreen && vid && state.playingVideo);
    pip.classList.toggle("hidden", !show);
    if (!show) {
      pip.classList.remove("pip-controls-visible");
      const volWrap = document.getElementById("pip-vol-wrap");
      if (volWrap) volWrap.classList.remove("open");
    }
    if (state.playingVideo) {
      pip.classList.remove("twitch", "kick", "video", "youtube");
      pip.classList.add(state.playingVideo.kind || "video");
      const titleEl = document.getElementById("mini-pip-title");
      if (titleEl) {
        titleEl.textContent = state.playingVideo.author || state.playingVideo.login || "Directo";
      }
      const dotEl = document.getElementById("mini-pip-dot");
      if (dotEl) {
        dotEl.className = `mini-pip-dot ${state.playingVideo.kind || ""}`;
      }
      const liveDot = document.getElementById("pip-live-dot");
      if (liveDot) {
        liveDot.className = `mini-pip-dot live-pulse ${state.playingVideo.kind || ""}`;
      }
    }
    if (show) {
      positionMiniPipCorner(false);
      syncVideoElementState();
      updateYtTimeDom();
    }
    updatePipPeekVisibility();
  }

  function initMiniPipDrag() {
    const pip = document.getElementById("sp-mini-pip");
    const resizer = document.getElementById("mini-pip-resize");
    if (!pip) return;
    let startX = 0, startY = 0, origL = 0, origT = 0, origW = 296, origR = 0, origB = 0;
    let dragging = false, resizing = false, moved = false;
    let pipHideTimer = null;

    function pingPipControls() {
      pip.classList.add("pip-controls-visible");
      clearTimeout(pipHideTimer);
      pipHideTimer = setTimeout(() => {
        if (
          !dragging &&
          !resizing &&
          !pip.querySelector("#pip-vol-slider:active") &&
          !pip.querySelector("#pip-seek-slider:active") &&
          !pip.querySelector(".mini-pip-vol-wrap.open")
        ) {
          pip.classList.remove("pip-controls-visible");
        }
      }, 1050);
    }

    function hidePipControls() {
      clearTimeout(pipHideTimer);
      if (!dragging && !resizing && !pip.querySelector("#pip-vol-slider:active")) {
        const vw = document.getElementById("pip-vol-wrap");
        if (vw) vw.classList.remove("open");
        pip.classList.remove("pip-controls-visible");
      }
    }

    pip.addEventListener("mouseenter", pingPipControls);
    pip.addEventListener("mousemove", pingPipControls);
    pip.addEventListener("mouseleave", hidePipControls);
    pip.addEventListener("input", pingPipControls);

    if (resizer) {
      resizer.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        resizing = true;
        const rect = pip.getBoundingClientRect();
        startX = e.clientX;
        startY = e.clientY;
        origW = rect.width;
        origR = rect.right;
        origB = rect.bottom;
        pip.classList.add("dragging");
        resizer.setPointerCapture(e.pointerId);
      });

      resizer.addEventListener("pointermove", (e) => {
        if (!resizing) return;
        const dx = startX - e.clientX;
        const dy = Math.round(((startY - e.clientY) * 16) / 9);
        const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
        const newW = clampPipWidth(origW + delta);
        const newH = Math.round((newW * 9) / 16);
        state.pipWidth = newW;
        pip.style.width = `${newW}px`;
        pip.style.height = `${newH}px`;
        applyPipSizeClasses(pip, newW);
        pip.style.left = `${Math.max(8, origR - newW)}px`;
        pip.style.top = `${Math.max(8, origB - newH)}px`;
      });

      const endResize = (e) => {
        if (!resizing) return;
        resizing = false;
        try { resizer.releasePointerCapture(e.pointerId); } catch (_) {}
        pip.classList.remove("dragging");
        positionMiniPipCorner(true);
        scheduleSaveState();
      };
      resizer.addEventListener("pointerup", endResize);
      resizer.addEventListener("pointercancel", endResize);
    }

    pip.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest("button") || e.target.closest("input") || e.target.closest("#mini-pip-resize") || e.target.closest(".mini-pip-vol-pop") || e.target.closest(".mini-pip-seek-wrap")) return;
      dragging = true;
      moved = false;
      const rect = pip.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origL = rect.left;
      origT = rect.top;
      pip.setPointerCapture(e.pointerId);
    });

    pip.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 5) {
        moved = true;
        pip.classList.add("dragging");
      }
      if (!moved) return;
      const maxL = window.innerWidth - pip.offsetWidth - 8;
      const maxT = window.innerHeight - pip.offsetHeight - 8;
      const nx = Math.max(8, Math.min(maxL, origL + dx));
      const ny = Math.max(8, Math.min(maxT, origT + dy));
      pip.style.left = `${nx}px`;
      pip.style.top = `${ny}px`;
    });

    let pipClickTimer = null;
    let pipLastTapTs = 0;

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      try { pip.releasePointerCapture(e.pointerId); } catch (_) {}
      pip.classList.remove("dragging");
      if (!moved) {
        const now = performance.now();
        if (now - pipLastTapTs < 260) {
          pipLastTapTs = 0;
          clearTimeout(pipClickTimer);
          pipClickTimer = null;
          toggleTheater();
          return;
        }
        pipLastTapTs = now;
        clearTimeout(pipClickTimer);
        pipClickTimer = setTimeout(() => {
          pipClickTimer = null;
          if (state.playingVideo && (!state.playerOpen || state.playerKind === "music")) {
            state.paused = !state.paused;
            syncVideoElementState();
            if (state.paused) saveYtPlaybackProgress(true);
            pingPipControls();
          }
        }, 230);
        return;
      }
      const rect = pip.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const corners = ["tl", "tr", "bl", "br"];
      let best = "br";
      let bestDist = Infinity;
      for (const c of corners) {
        const pt = pipCornerCoords(c);
        const pcx = pt.left + pip.offsetWidth / 2;
        const pcy = pt.top + pip.offsetHeight / 2;
        const d = Math.hypot(cx - pcx, cy - pcy);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      state.pipCorner = best;
      positionMiniPipCorner(true);
      scheduleSaveState();
    };

    pip.addEventListener("pointerup", endDrag);
    pip.addEventListener("pointercancel", endDrag);
    window.addEventListener("resize", () => {
      state.pipWidth = clampPipWidth(state.pipWidth);
      if (!pip.classList.contains("hidden")) positionMiniPipCorner(false);
    });
  }

  return {
    pipWidthLimits,
    clampPipWidth,
    pipCornerCoords,
    applyPipSizeClasses,
    positionMiniPipCorner,
    updatePipPeekVisibility,
    updateMiniPipVisibility,
    initMiniPipDrag,
  };
}
