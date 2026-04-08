import { useEffect, useRef, useState, useCallback, TouchEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Trophy, RotateCcw, Play } from 'lucide-react';
import { fetchTopScores, submitScore, type LeaderboardEntry } from './lib/leaderboard';

const INITIAL_SPEED = 3;
const SPEED_INCREMENT = 0.0005;
const TURN_SPEED = 0.18;        // Snappy turning
const GROWTH_PER_TARGET = 15;
const INITIAL_LENGTH = 30;
const TARGET_RADIUS = 6;
const COLLISION_RADIUS = 5;
const OBSTACLE_SPAWN_CHANCE = 0.002;
const MAX_OBSTACLES = 5;

type Point = { x: number; y: number };
type GameState = 'START' | 'PLAYING' | 'GAMEOVER';
type Obstacle = { x: number; y: number; radius: number; opacity: number; targetOpacity: number };

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<GameState>('START');
  const [score, setScore] = useState(0);
  const scoreRef = useRef(0);
  const [highScore, setHighScore] = useState(() => {
    const saved = localStorage.getItem('flow-highscore');
    return saved ? parseInt(saved, 10) : 0;
  });

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [playerName, setPlayerName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const headRef = useRef<Point>({ x: 0, y: 0 });
  const angleRef = useRef(0);
  const targetAngleRef = useRef(0);
  const trailRef = useRef<Point[]>([]);
  const targetRef = useRef<Point | null>(null);
  const obstaclesRef = useRef<Obstacle[]>([]);
  const speedRef = useRef(INITIAL_SPEED);
  const lengthRef = useRef(INITIAL_LENGTH);
  const frameRef = useRef(0);
  const dimensionsRef = useRef({ width: 0, height: 0 });

  // For tap-zone detection
  const lastTapRef = useRef<number>(0);

  const loadLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);
    try {
      const data = await fetchTopScores();
      setLeaderboard(data);
    } catch { } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  const spawnTarget = () => {
    const { width, height } = dimensionsRef.current;
    // Larger margin so dot is never off screen on mobile
    const marginX = Math.max(60, width * 0.1);
    const marginY = Math.max(100, height * 0.15);
    let newTarget: Point;
    let attempts = 0;
    let isValid = false;
    do {
      newTarget = {
        x: marginX + Math.random() * (width - marginX * 2),
        y: marginY + Math.random() * (height - marginY * 2),
      };
      const distToHead = Math.hypot(newTarget.x - headRef.current.x, newTarget.y - headRef.current.y);
      if (distToHead < 120) {
        isValid = false;
      } else {
        isValid = !obstaclesRef.current.some(obs => {
          if (obs.opacity < 0.01) return false;
          return Math.hypot(newTarget.x - obs.x, newTarget.y - obs.y) < obs.radius + 40;
        });
      }
      attempts++;
    } while (!isValid && attempts < 50);
    targetRef.current = newTarget;
  };

  const spawnObstacle = () => {
    if (obstaclesRef.current.length >= MAX_OBSTACLES) return;
    const { width, height } = dimensionsRef.current;
    const margin = 100;
    let newObs: Obstacle;
    let attempts = 0;
    let isValid = false;
    do {
      const radius = 20 + Math.random() * 40;
      newObs = { x: margin + Math.random() * (width - margin * 2), y: margin + Math.random() * (height - margin * 2), radius, opacity: 0, targetOpacity: 0.15 };
      isValid = true;
      if (targetRef.current) {
        if (Math.hypot(newObs.x - targetRef.current.x, newObs.y - targetRef.current.y) < newObs.radius + 50) isValid = false;
      }
      if (Math.hypot(newObs.x - headRef.current.x, newObs.y - headRef.current.y) < newObs.radius + 100) isValid = false;
      attempts++;
    } while (!isValid && attempts < 30);
    if (isValid) obstaclesRef.current.push(newObs);
  };

  const initGame = useCallback(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    if (canvasRef.current) {
      canvasRef.current.width = w * dpr;
      canvasRef.current.height = h * dpr;
      canvasRef.current.style.width = w + 'px';
      canvasRef.current.style.height = h + 'px';
    }
    dimensionsRef.current = { width: w, height: h };
    const startX = w / 2;
    const startY = h / 2;
    const startAngle = -Math.PI / 2;
    headRef.current = { x: startX, y: startY };
    angleRef.current = startAngle;
    targetAngleRef.current = startAngle;
    trailRef.current = [];
    for (let i = 0; i < INITIAL_LENGTH; i++) {
      trailRef.current.push({ x: startX - Math.cos(startAngle) * i * INITIAL_SPEED, y: startY - Math.sin(startAngle) * i * INITIAL_SPEED });
    }
    trailRef.current.reverse();
    speedRef.current = INITIAL_SPEED;
    lengthRef.current = INITIAL_LENGTH;
    frameRef.current = 0;
    scoreRef.current = 0;
    setScore(0);
    spawnTarget();
    obstaclesRef.current = [];
  }, []);

  // Keyboard input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const a = angleRef.current;
      if (e.key === 'ArrowUp' && Math.abs(a - Math.PI / 2) > 0.1) targetAngleRef.current = -Math.PI / 2;
      if (e.key === 'ArrowDown' && Math.abs(a + Math.PI / 2) > 0.1) targetAngleRef.current = Math.PI / 2;
      if (e.key === 'ArrowLeft' && Math.abs(a - 0) > 0.1) targetAngleRef.current = Math.PI;
      if (e.key === 'ArrowRight' && Math.abs(a - Math.PI) > 0.1) targetAngleRef.current = 0;
    };
    window.addEventListener('keydown', handleKeyDown);
    const handleResize = () => {
      if (canvasRef.current) {
        const dpr = window.devicePixelRatio || 1;
        const w = window.innerWidth;
        const h = window.innerHeight;
        canvasRef.current.width = w * dpr;
        canvasRef.current.height = h * dpr;
        canvasRef.current.style.width = w + 'px';
        canvasRef.current.style.height = h + 'px';
        dimensionsRef.current = { width: w, height: h };
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const touchStartRef = useRef<Point | null>(null);

  const handleTouchStart = (e: TouchEvent) => {
    if (gameState !== 'PLAYING') return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (!touchStartRef.current || gameState !== 'PLAYING') return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    // Low threshold — 10px is enough to register intent
    if (Math.max(absDx, absDy) < 10) return;

    const a = angleRef.current;
    if (absDx > absDy) {
      // Horizontal swipe
      if (dx > 0) {
        // Swipe right — turn right unless already going right
        if (!(Math.abs(a) < 0.3)) targetAngleRef.current = 0;
      } else {
        // Swipe left — turn left unless already going left
        if (!(Math.abs(a - Math.PI) < 0.3 || Math.abs(a + Math.PI) < 0.3)) targetAngleRef.current = Math.PI;
      }
    } else {
      // Vertical swipe
      if (dy > 0) {
        // Swipe down — turn down unless already going down
        if (!(Math.abs(a - Math.PI / 2) < 0.3)) targetAngleRef.current = Math.PI / 2;
      } else {
        // Swipe up — turn up unless already going up
        if (!(Math.abs(a + Math.PI / 2) < 0.3)) targetAngleRef.current = -Math.PI / 2;
      }
    }
    // Reset so each swipe is fresh
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = () => {
    touchStartRef.current = null;
  };

  // Game loop
  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    let animationId: number;

    const update = () => {
      const { width, height } = dimensionsRef.current;

      // Smooth but snappy turning
      let angleDiff = targetAngleRef.current - angleRef.current;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      angleRef.current += angleDiff * TURN_SPEED;

      speedRef.current += SPEED_INCREMENT;
      const head = headRef.current;
      const newHead: Point = {
        x: head.x + Math.cos(angleRef.current) * speedRef.current,
        y: head.y + Math.sin(angleRef.current) * speedRef.current,
      };

      if (newHead.x < 0 || newHead.x > width || newHead.y < 0 || newHead.y > height) {
        setGameState('GAMEOVER');
        return;
      }

      const skipRecent = 20;
      for (let i = 0; i < trailRef.current.length - skipRecent; i++) {
        if (Math.hypot(newHead.x - trailRef.current[i].x, newHead.y - trailRef.current[i].y) < COLLISION_RADIUS) {
          setGameState('GAMEOVER');
          return;
        }
      }

      for (const obs of obstaclesRef.current) {
        if (obs.opacity < 0.05) continue;
        if (Math.hypot(newHead.x - obs.x, newHead.y - obs.y) < obs.radius + COLLISION_RADIUS) {
          setGameState('GAMEOVER');
          return;
        }
      }

      headRef.current = newHead;
      trailRef.current.push(newHead);
      if (trailRef.current.length > lengthRef.current) trailRef.current.shift();

      if (targetRef.current && Math.hypot(newHead.x - targetRef.current.x, newHead.y - targetRef.current.y) < TARGET_RADIUS + COLLISION_RADIUS) {
        scoreRef.current += 1;
        setScore(scoreRef.current);
        lengthRef.current += GROWTH_PER_TARGET;
        spawnTarget();
        if (Math.random() < OBSTACLE_SPAWN_CHANCE * 500) spawnObstacle();
      }

      if (Math.random() < OBSTACLE_SPAWN_CHANCE && frameRef.current > 300) spawnObstacle();

      obstaclesRef.current.forEach(obs => {
        obs.opacity += (obs.targetOpacity - obs.opacity) * 0.01;
        if (frameRef.current % 600 === 0 && Math.random() < 0.1) {
          obs.targetOpacity = obs.targetOpacity === 0 ? 0.15 : 0;
        }
      });

      frameRef.current++;
    };

    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const { width, height } = dimensionsRef.current;
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Obstacles
      obstaclesRef.current.forEach(obs => {
        if (obs.opacity <= 0) return;
        ctx.beginPath();
        ctx.arc(obs.x, obs.y, obs.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${obs.opacity})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 255, 255, ${obs.opacity * 2})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // Target dot — bigger with stronger glow for mobile visibility
      if (targetRef.current) {
        const pulse = Math.sin(Date.now() / 200) * 3;
        const r = TARGET_RADIUS + pulse;
        // Main dot
        ctx.beginPath();
        ctx.arc(targetRef.current.x, targetRef.current.y, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.shadowBlur = 25;
        ctx.shadowColor = 'white';
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      // Trail
      if (trailRef.current.length > 1) {
        ctx.beginPath();
        ctx.moveTo(trailRef.current[0].x, trailRef.current[0].y);
        for (let i = 1; i < trailRef.current.length - 2; i++) {
          const xc = (trailRef.current[i].x + trailRef.current[i + 1].x) / 2;
          const yc = (trailRef.current[i].y + trailRef.current[i + 1].y) / 2;
          ctx.quadraticCurveTo(trailRef.current[i].x, trailRef.current[i].y, xc, yc);
        }
        ctx.quadraticCurveTo(
          trailRef.current[trailRef.current.length - 2].x,
          trailRef.current[trailRef.current.length - 2].y,
          trailRef.current[trailRef.current.length - 1].x,
          trailRef.current[trailRef.current.length - 1].y
        );
        const gradient = ctx.createLinearGradient(
          trailRef.current[0].x, trailRef.current[0].y,
          headRef.current.x, headRef.current.y
        );
        gradient.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
        gradient.addColorStop(1, 'rgba(255, 255, 255, 1)');
        ctx.strokeStyle = gradient;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      // Head glow
      ctx.beginPath();
      ctx.arc(headRef.current.x, headRef.current.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = 'white';
      ctx.shadowBlur = 15;
      ctx.shadowColor = 'white';
      ctx.fill();
      ctx.shadowBlur = 0;
    };

    const loop = () => {
      update();
      draw();
      animationId = requestAnimationFrame(loop);
    };

    animationId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animationId);
  }, [gameState]);

  const startGame = () => {
    initGame();
    setSubmitted(false);
    setPlayerName('');
    setSubmitError('');
    setTimeout(() => setGameState('PLAYING'), 10);
  };

  const handleSubmitScore = async () => {
    if (!playerName.trim() || score === 0) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await submitScore(playerName.trim(), score);
      setSubmitted(true);
      await loadLeaderboard();
    } catch {
      setSubmitError('Failed to submit. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (gameState === 'GAMEOVER') {
      if (score > highScore) {
        setHighScore(score);
        localStorage.setItem('flow-highscore', score.toString());
      }
      loadLeaderboard();
    }
  }, [gameState]);

  return (
    <div
      id="game-container"
      className="relative w-full h-screen bg-[#050505] overflow-hidden font-sans text-white select-none touch-none"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />

      {/* Score HUD */}
      <div className="absolute top-8 left-8 pointer-events-none z-10">
        <div className="flex flex-col gap-1">
          <span className="text-xs uppercase tracking-[0.3em] text-white/40 font-medium">Score</span>
          <span className="text-4xl font-light tracking-tighter">{score}</span>
        </div>
      </div>
      <div className="absolute top-8 right-8 pointer-events-none text-right z-10">
        <div className="flex flex-col gap-1">
          <span className="text-xs uppercase tracking-[0.3em] text-white/20 font-medium">Best</span>
          <span className="text-xl font-light tracking-tighter text-white/40">{highScore}</span>
        </div>
      </div>

      <AnimatePresence>

        {/* START */}
        {gameState === 'START' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm z-20"
          >
            <motion.h1
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="text-6xl md:text-8xl font-thin tracking-[0.2em] md:tracking-[0.5em] mb-12 uppercase text-center px-4"
            >
              Flow
            </motion.h1>
            <motion.button
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.4 }}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={startGame}
              className="group flex items-center gap-4 px-8 py-4 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition-colors"
            >
              <Play size={20} className="fill-white" />
              <span className="text-sm uppercase tracking-[0.2em]">Begin Journey</span>
            </motion.button>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.6 }}
              className="mt-10 text-white/30 text-xs uppercase tracking-[0.2em] text-center px-8"
            >
              <p className="mb-2">Tap where you want to go</p>
              <p>Arrows on desktop</p>
            </motion.div>
            {highScore > 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.8 }}
                className="mt-6 text-white/20 text-[10px] uppercase tracking-widest"
              >
                Best: {highScore}
              </motion.div>
            )}
          </motion.div>
        )}

        {/* GAME OVER */}
        {gameState === 'GAMEOVER' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 backdrop-blur-md overflow-y-auto z-20"
          >
            <div className="min-h-full flex flex-col items-center px-6 py-16">

              <div className="flex flex-col items-center mb-2 mt-8">
                <span className="text-xs uppercase tracking-[0.4em] text-white/40 mb-4 block">Flow Interrupted</span>
                <span className="text-8xl font-light tracking-tighter leading-none">{score}</span>
                <span className="text-white/20 text-xs uppercase tracking-widest mt-3">Points</span>
              </div>

              <div className="flex flex-col items-center mb-8">
                <span className="text-[10px] uppercase tracking-widest text-white/20">Best</span>
                <span className="text-2xl font-light">{highScore}</span>
                {score === highScore && score > 0 && (
                  <div className="flex items-center gap-2 text-yellow-500/80 mt-1">
                    <Trophy size={12} />
                    <span className="text-[10px] uppercase tracking-[0.2em] font-bold">New High Score</span>
                  </div>
                )}
              </div>

              {score > 0 && (
                <div className="w-full max-w-sm mb-8">
                  {!submitted ? (
                    <div className="flex flex-col items-center gap-3">
                      <span className="text-[10px] uppercase tracking-widest text-white/20">Submit Your Score</span>
                      <div className="flex w-full gap-2">
                        <input
                          type="text"
                          placeholder="Your name"
                          maxLength={20}
                          value={playerName}
                          onChange={e => setPlayerName(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && handleSubmitScore()}
                          className="flex-1 bg-white/5 border border-white/10 rounded-full px-5 py-3 text-sm text-white placeholder-white/20 outline-none focus:border-white/30 transition-colors"
                        />
                        <button
                          onClick={handleSubmitScore}
                          disabled={!playerName.trim() || submitting}
                          className="px-6 py-3 bg-white text-black rounded-full text-sm font-medium transition-all active:scale-95 hover:bg-white/90 disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          {submitting ? '...' : 'Submit'}
                        </button>
                      </div>
                      {submitError && <p className="text-red-400 text-[10px]">{submitError}</p>}
                    </div>
                  ) : (
                    <div className="text-center text-white/40 text-[10px] uppercase tracking-[0.3em]">Score submitted ✓</div>
                  )}
                </div>
              )}

              <div className="w-full max-w-sm mb-8">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-[10px] uppercase tracking-[0.3em] text-white/20">Global Top 100</span>
                  <span className="text-[10px] uppercase tracking-[0.3em] text-white/20">Name / Score</span>
                </div>
                <div className="bg-white/[0.03] border border-white/5 rounded-2xl overflow-hidden">
                  {leaderboardLoading ? (
                    <div className="flex items-center justify-center py-10">
                      <span className="text-white/20 text-[10px] uppercase tracking-widest">Loading...</span>
                    </div>
                  ) : leaderboard.length === 0 ? (
                    <div className="flex items-center justify-center py-10">
                      <span className="text-white/20 text-[10px] uppercase tracking-widest">No scores yet</span>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/5">
                      {leaderboard.map((entry, index) => (
                        <div key={entry.id} className="flex items-center justify-between px-5 py-3">
                          <div className="flex items-center gap-4">
                            <span className={`text-[11px] tabular-nums w-5 ${index === 0 ? 'text-yellow-400/80' : index === 1 ? 'text-white/50' : index === 2 ? 'text-orange-400/60' : 'text-white/20'}`}>#{index + 1}</span>
                            <span className="text-sm font-light truncate max-w-[160px]">{entry.name}</span>
                          </div>
                          <span className="text-sm tabular-nums font-light">{entry.score}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <button
                onClick={startGame}
                className="flex items-center gap-3 px-10 py-4 bg-white text-black rounded-full transition-all active:scale-95 font-medium mb-8"
              >
                <RotateCcw size={16} />
                Try Again
              </button>

            </div>
          </motion.div>
        )}

      </AnimatePresence>

      <footer className="absolute bottom-6 left-0 right-0 text-center text-white/5 text-[9px] uppercase tracking-[0.6em] pointer-events-none z-10">
        Arcade Series 07
      </footer>
    </div>
  );
}
