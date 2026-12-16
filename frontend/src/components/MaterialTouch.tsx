'use client';
import { useEffect } from 'react';

export default function MaterialTouch() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let activeEl: HTMLElement | null = null;
    const clearPress = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (activeEl) { activeEl.classList.remove('m3-long-press'); activeEl = null; }
    };
    const onDown = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest('button, a, [role=button], .rounded-2xl') as HTMLElement | null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 1.8;
      const ripple = document.createElement('span');
      ripple.className = 'm3-ripple';
      ripple.style.width = ripple.style.height = size + 'px';
      ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
      ripple.style.top = (e.clientY - rect.top - size / 2) + 'px';
      if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
      target.style.overflow = 'hidden';
      target.appendChild(ripple);
      setTimeout(() => ripple.remove(), 600);
      activeEl = target;
      timer = setTimeout(() => { if (activeEl) activeEl.classList.add('m3-long-press'); }, 300);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', clearPress, true);
    window.addEventListener('pointercancel', clearPress, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', clearPress, true);
      window.removeEventListener('pointercancel', clearPress, true);
    };
  }, []);
  return null;
}
