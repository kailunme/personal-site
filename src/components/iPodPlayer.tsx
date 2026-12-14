import { useState, useEffect, useRef } from 'react';
import { MixedText } from './MixedText';

// Files in public/audio are loudness-normalized (about -15 LUFS) by scripts/normalize-audio.mjs
// from the originals in audio-src/, so every track plays at the same level on every device.
const PLAYLIST = [
  { title: "Fear",    artist: "alyzea",  src: "/audio/Fear.m4a" },
  { title: "New You", artist: "Xploshi", src: "/audio/New You.m4a" },
  { title: "alyzea channel", artist: "alyzea", src: "/audio/alyzea - alyzea channel.m4a" },
  { title: "Aquatic Ambience (Piano Instrumental)", artist: "Max Emanuel", src: "/audio/Max Emanuel - Aquatic Ambience (Piano Instrumental).m4a" },
];

interface Props { title?: string; artist?: string; }

export default function iPodPlayer({ title }: Props) {
  const startIdx = PLAYLIST.findIndex(t => t.title === title);
  const [trackIdx, setTrackIdx] = useState(startIdx >= 0 ? startIdx : 0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressRef = useRef<HTMLDivElement | null>(null);

  const track = PLAYLIST[trackIdx];

  // create/swap audio element when track changes
  useEffect(() => {
    const audio = new Audio(track.src);
    audioRef.current = audio;
    setElapsed(0);
    setDuration(0);

    audio.addEventListener('loadedmetadata', () => setDuration(audio.duration));
    audio.addEventListener('timeupdate', () => setElapsed(audio.currentTime));
    audio.addEventListener('ended', () => {
      setTrackIdx(i => (i + 1) % PLAYLIST.length);
    });

    if (isPlaying) {
      audio.play().catch(() => setIsPlaying(false));
    }

    return () => {
      audio.pause();
      audio.src = '';
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackIdx]);

  // sync play/pause state to audio element
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.play().catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }
  }, [isPlaying]);

  const fmt = (s: number) => {
    if (!isFinite(s)) return '0:00';
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  };

  const progress = duration > 0 ? (elapsed / duration) * 100 : 0;

  // The bar width is the only dynamic style; set it through a ref instead of a style attribute.
  useEffect(() => {
    progressRef.current?.style.setProperty('width', `${progress}%`);
  }, [progress]);

  const handlePrev = () => setTrackIdx(i => (i - 1 + PLAYLIST.length) % PLAYLIST.length);
  const handleNext = () => setTrackIdx(i => (i + 1) % PLAYLIST.length);
  const handlePlay = () => setIsPlaying(p => !p);

  return (
    <div className="ipod">
      <div className="ipod-body">
        {/* glass screen */}
        <div className="ipod-screen">
          <div className="ipod-status">
            {isPlaying ? (
              <span className="ipod-eq" aria-hidden="true">
                <span /><span /><span /><span />
              </span>
            ) : (
              <span className="ipod-note" aria-hidden="true">♪</span>
            )}
            <span className="ipod-status-label">Now Playing</span>
          </div>
          <div className="ipod-title"><MixedText text={track.title} /></div>
          <div className="ipod-artist"><MixedText text={track.artist} /></div>
          <div className="ipod-progress">
            <div className="ipod-progress-fill" ref={progressRef} />
          </div>
          <div className="ipod-time">
            <span>{fmt(elapsed)}</span>
            <span>{duration > 0 ? `-${fmt(duration - elapsed)}` : '-0:00'}</span>
          </div>
        </div>

        {/* click wheel */}
        <div className="ipod-wheel">
          <button type="button" aria-label="menu" className="ipod-zone ipod-zone-menu" />
          <button type="button" aria-label="previous" className="ipod-zone ipod-zone-prev" onClick={handlePrev} />
          <button type="button" aria-label="next" className="ipod-zone ipod-zone-next" onClick={handleNext} />
          <button type="button" aria-label="play/pause" className="ipod-zone ipod-zone-play" onClick={handlePlay} />

          <span className="ipod-wheel-label ipod-wheel-menu">MENU</span>
          <span className="ipod-wheel-label ipod-wheel-prev">
            <svg width="12" height="7" viewBox="0 0 12 7"><rect x="0" y="0" width="1.5" height="7"/><polygon points="6.5,0 6.5,7 2.5,3.5"/><polygon points="11,0 11,7 7,3.5"/></svg>
          </span>
          <span className="ipod-wheel-label ipod-wheel-next">
            <svg width="12" height="7" viewBox="0 0 12 7"><polygon points="1,0 1,7 5,3.5"/><polygon points="5.5,0 5.5,7 9.5,3.5"/><rect x="10.5" y="0" width="1.5" height="7"/></svg>
          </span>
          <span className="ipod-wheel-label ipod-wheel-play">
            <svg width="15" height="7" viewBox="0 0 15 7"><polygon points="0,0 0,7 5,3.5"/><rect x="7" y="0" width="2" height="7"/><rect x="11" y="0" width="2" height="7"/></svg>
          </span>

          <button type="button" aria-label="play/pause" className="ipod-center" onClick={handlePlay} />
        </div>
      </div>
    </div>
  );
}
