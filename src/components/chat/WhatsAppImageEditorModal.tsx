import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Crop,
  Download,
  Loader2,
  Pencil,
  RotateCw,
  Send,
  Smile,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { useBackButtonClose } from '../../hooks/useOverlayDismiss';

interface WhatsAppImageEditorModalProps {
  isOpen: boolean;
  file: File | null;
  initialCaption?: string;
  targetLabel?: string;
  onClose: () => void;
  onSend: (editedFile: File, caption: string) => Promise<void>;
}

interface DrawStroke {
  color: string;
  size: number;
  points: Array<{ x: number; y: number }>;
}

interface TextStamp {
  id: string;
  text: string;
  color: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

interface EmojiStamp {
  id: string;
  emoji: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

const COLORS = ['#ffffff', '#10b981', '#ef4444', '#f59e0b', '#3b82f6', '#ec4899', '#111827'];
const QUICK_STICKERS = ['❤️', '😂', '🔥', '👍', '🎉', '😍', '🙏', '⭐', '💯', '😎'];
const CROP_MODES: Array<{ id: 'free' | '1:1' | '4:3' | '16:9'; label: string }> = [
  { id: 'free', label: 'Original' },
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: '16:9', label: '16:9' },
];

export const WhatsAppImageEditorModal: React.FC<WhatsAppImageEditorModalProps> = ({
  isOpen,
  file,
  initialCaption = '',
  targetLabel = 'Chat',
  onClose,
  onSend,
}) => {
  const [caption, setCaption] = useState(initialCaption);
  const [hdMode, setHdMode] = useState(false);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [cropIdx, setCropIdx] = useState(0);
  const [activeTool, setActiveTool] = useState<'none' | 'draw' | 'text' | 'emoji'>('none');
  const [activeColor, setActiveColor] = useState('#ef4444');
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [texts, setTexts] = useState<TextStamp[]>([]);
  const [emojis, setEmojis] = useState<EmojiStamp[]>([]);
  const [draftText, setDraftText] = useState('');
  const [showTextInput, setShowTextInput] = useState(false);
  const [sending, setSending] = useState(false);

  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentStrokeRef = useRef<DrawStroke | null>(null);
  const dragTargetRef = useRef<{ kind: 'text' | 'emoji'; id: string } | null>(null);

  useBackButtonClose(isOpen && !sending, onClose, 'image-editor');

  useEffect(() => {
    setCaption(initialCaption);
  }, [initialCaption, file]);

  useEffect(() => {
    if (!isOpen || !file) {
      setImgEl(null);
      setRotation(0);
      setCropIdx(0);
      setActiveTool('none');
      setStrokes([]);
      setTexts([]);
      setEmojis([]);
      setShowTextInput(false);
      setDraftText('');
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImgEl(img);
    img.src = url;

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [isOpen, file]);

  const cropMode = CROP_MODES[cropIdx];

  const getCropDimensions = (img: HTMLImageElement, rot: number, modeId: string) => {
    const rotated = rot % 180 !== 0;
    const rawW = rotated ? img.naturalHeight : img.naturalWidth;
    const rawH = rotated ? img.naturalWidth : img.naturalHeight;

    if (modeId === 'free') {
      return { w: rawW, h: rawH, sx: 0, sy: 0, sw: rawW, sh: rawH };
    }

    const targetRatio = modeId === '1:1' ? 1 : modeId === '4:3' ? 4 / 3 : 16 / 9;
    const rawRatio = rawW / Math.max(1, rawH);

    let sw = rawW;
    let sh = rawH;
    if (rawRatio > targetRatio) {
      sw = Math.round(rawH * targetRatio);
    } else {
      sh = Math.round(rawW / targetRatio);
    }
    const sx = Math.round((rawW - sw) / 2);
    const sy = Math.round((rawH - sh) / 2);
    return { w: sw, h: sh, sx, sy, sw, sh };
  };

  const renderToCanvas = (
    targetCanvas: HTMLCanvasElement,
    img: HTMLImageElement,
    maxDimension?: number
  ) => {
    const { sx, sy, sw, sh } = getCropDimensions(img, rotation, cropMode.id);
    const scale = maxDimension && Math.max(sw, sh) > maxDimension
      ? maxDimension / Math.max(sw, sh)
      : 1;

    const outW = Math.max(1, Math.round(sw * scale));
    const outH = Math.max(1, Math.round(sh * scale));
    targetCanvas.width = outW;
    targetCanvas.height = outH;

    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, outW, outH);

    // Draw rotated source into temp canvas first for clean crop
    const rotated = rotation % 180 !== 0;
    const rawW = rotated ? img.naturalHeight : img.naturalWidth;
    const rawH = rotated ? img.naturalWidth : img.naturalHeight;

    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = rawW;
    rotCanvas.height = rawH;
    const rotCtx = rotCanvas.getContext('2d');
    if (rotCtx) {
      rotCtx.save();
      rotCtx.translate(rawW / 2, rawH / 2);
      rotCtx.rotate((rotation * Math.PI) / 180);
      rotCtx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      rotCtx.restore();

      ctx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
    }

    // Draw brush strokes
    strokes.forEach((stroke) => {
      if (stroke.points.length < 2) return;
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = Math.max(2, stroke.size * (outW / 500));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      stroke.points.forEach((pt, idx) => {
        const px = pt.x * outW;
        const py = pt.y * outH;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    });

    // Draw emoji stickers
    emojis.forEach((item) => {
      ctx.save();
      const fontSize = Math.max(28, Math.round(outW * 0.1));
      ctx.font = `${fontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.emoji, item.x * outW, item.y * outH);
      ctx.restore();
    });

    // Draw text overlays
    texts.forEach((item) => {
      ctx.save();
      const fontSize = Math.max(18, Math.round(outW * 0.055));
      ctx.font = `700 ${fontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(3, fontSize * 0.14);
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(item.text, item.x * outW, item.y * outH);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, item.x * outW, item.y * outH);
      ctx.restore();
    });
  };

  useEffect(() => {
    if (!imgEl || !canvasRef.current) return;
    renderToCanvas(canvasRef.current, imgEl, 1080);
  }, [imgEl, rotation, cropIdx, strokes, texts, emojis]);

  const getNormalizedCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0.5, y: 0.5 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedCoords(e);

    if (activeTool === 'draw') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const newStroke: DrawStroke = {
        color: activeColor,
        size: 5,
        points: [pt],
      };
      currentStrokeRef.current = newStroke;
      setStrokes((prev) => [...prev, newStroke]);
      return;
    }

    // Check if user tapped near an existing text or emoji stamp to drag it
    const hitEmoji = [...emojis]
      .reverse()
      .find((em) => Math.hypot(em.x - pt.x, em.y - pt.y) < 0.09);
    if (hitEmoji) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragTargetRef.current = { kind: 'emoji', id: hitEmoji.id };
      return;
    }

    const hitText = [...texts]
      .reverse()
      .find((tx) => Math.hypot(tx.x - pt.x, tx.y - pt.y) < 0.12);
    if (hitText) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragTargetRef.current = { kind: 'text', id: hitText.id };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedCoords(e);

    if (activeTool === 'draw' && currentStrokeRef.current) {
      currentStrokeRef.current.points.push(pt);
      setStrokes((prev) => {
        const copy = [...prev];
        copy[copy.length - 1] = { ...currentStrokeRef.current! };
        return copy;
      });
      return;
    }

    if (dragTargetRef.current) {
      const target = dragTargetRef.current;
      if (target.kind === 'emoji') {
        setEmojis((prev) =>
          prev.map((em) => (em.id === target.id ? { ...em, x: pt.x, y: pt.y } : em))
        );
      } else {
        setTexts((prev) =>
          prev.map((tx) => (tx.id === target.id ? { ...tx, x: pt.x, y: pt.y } : tx))
        );
      }
    }
  };

  const handlePointerUp = () => {
    currentStrokeRef.current = null;
    dragTargetRef.current = null;
  };

  const buildOutputFile = async (): Promise<File> => {
    if (!imgEl || !file) throw new Error('No image loaded');
    const outCanvas = document.createElement('canvas');
    renderToCanvas(outCanvas, imgEl, hdMode ? 2400 : 1440);

    return new Promise<File>((resolve, reject) => {
      outCanvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Could not process edited image.'));
            return;
          }
          const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '');
          resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        hdMode ? 0.95 : 0.86
      );
    });
  };

  const handleDownloadPreview = async () => {
    try {
      const edited = await buildOutputFile();
      const url = URL.createObjectURL(edited);
      const link = document.createElement('a');
      link.href = url;
      link.download = edited.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {}
  };

  const handleConfirmSend = async () => {
    if (!file || sending) return;
    setSending(true);
    try {
      const hasEdits =
        rotation !== 0 ||
        cropIdx !== 0 ||
        strokes.length > 0 ||
        texts.length > 0 ||
        emojis.length > 0 ||
        hdMode;
      const finalFile = hasEdits ? await buildOutputFile() : file;
      await onSend(finalFile, caption.trim());
      onClose();
    } finally {
      setSending(false);
    }
  };

  const handleAddText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText.trim()) {
      setShowTextInput(false);
      return;
    }
    setTexts((prev) => [
      ...prev,
      {
        id: `txt_${Date.now()}`,
        text: draftText.trim(),
        color: activeColor,
        x: 0.5,
        y: 0.5,
      },
    ]);
    setDraftText('');
    setShowTextInput(false);
    setActiveTool('none');
  };

  const handleUndo = () => {
    if (activeTool === 'draw' && strokes.length > 0) {
      setStrokes((prev) => prev.slice(0, -1));
    } else if (emojis.length > 0) {
      setEmojis((prev) => prev.slice(0, -1));
    } else if (texts.length > 0) {
      setTexts((prev) => prev.slice(0, -1));
    } else if (strokes.length > 0) {
      setStrokes((prev) => prev.slice(0, -1));
    }
  };

  if (!isOpen || !file) return null;

  const editorContent = (
    <div className="fixed inset-0 z-[130] bg-black text-white flex flex-col select-none animate-in fade-in duration-150">
      {/* Top WhatsApp Image Editor Toolbar */}
      <div className="flex items-center justify-between px-3 sm:px-5 pt-3 pb-2 bg-gradient-to-b from-black/85 via-black/60 to-transparent z-20 shrink-0 gap-2">
        <button
          type="button"
          onClick={() => !sending && onClose()}
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors shrink-0"
          aria-label="Close editor"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
          {(strokes.length > 0 || texts.length > 0 || emojis.length > 0) && (
            <button
              type="button"
              onClick={handleUndo}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors shrink-0"
              title="Undo"
              aria-label="Undo"
            >
              <Undo2 className="w-4.5 h-4.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadPreview}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors shrink-0"
            title="Save edited photo"
            aria-label="Download photo"
          >
            <Download className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={() => setHdMode((v) => !v)}
            className={`h-10 px-2.5 rounded-full flex items-center justify-center text-xs font-extrabold border transition-colors cursor-pointer shrink-0 ${
              hdMode
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-white/10 text-white border-white/25 hover:bg-white/20'
            }`}
            title="Toggle HD quality"
            aria-label="Toggle HD quality"
          >
            HD
          </button>

          <button
            type="button"
            onClick={() => setCropIdx((i) => (i + 1) % CROP_MODES.length)}
            className={`h-10 px-2.5 rounded-full flex items-center gap-1 text-xs font-bold transition-colors cursor-pointer shrink-0 ${
              cropIdx !== 0
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={`Crop: ${cropMode.label}`}
            aria-label="Crop aspect ratio"
          >
            <Crop className="w-4 h-4" />
            {cropIdx !== 0 && <span>{cropMode.label}</span>}
          </button>

          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors shrink-0"
            title="Rotate 90°"
            aria-label="Rotate 90 degrees"
          >
            <RotateCw className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTool((t) => (t === 'emoji' ? 'none' : 'emoji'));
              setShowTextInput(false);
            }}
            className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
              activeTool === 'emoji'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="Add sticker / emoji"
            aria-label="Add emoji sticker"
          >
            <Smile className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTool('text');
              setShowTextInput(true);
            }}
            className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors shrink-0 font-bold text-sm ${
              activeTool === 'text' || showTextInput
                ? 'bg-indigo-500 text-white'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="Add text overlay"
            aria-label="Add text overlay"
          >
            <Type className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTool((t) => (t === 'draw' ? 'none' : 'draw'));
              setShowTextInput(false);
            }}
            className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
              activeTool === 'draw'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="Draw on photo"
            aria-label="Draw on photo"
          >
            <Pencil className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>

      {/* Color Bar (visible while Drawing or adding Text) */}
      {(activeTool === 'draw' || showTextInput) && (
        <div className="flex items-center justify-center gap-2 py-1.5 px-4 z-20 shrink-0">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setActiveColor(c)}
              className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                activeColor === c ? 'scale-125 border-white' : 'border-white/40'
              }`}
              style={{ backgroundColor: c }}
              aria-label={`Select color ${c}`}
            />
          ))}
        </div>
      )}

      {/* Sticker Picker Bar */}
      {activeTool === 'emoji' && (
        <div className="flex items-center justify-center gap-2 py-1.5 px-4 bg-white/10 backdrop-blur-md mx-auto rounded-full z-20 shrink-0">
          {QUICK_STICKERS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => {
                setEmojis((prev) => [
                  ...prev,
                  {
                    id: `em_${Date.now()}_${Math.random()}`,
                    emoji: em,
                    x: 0.5 + (Math.random() * 0.16 - 0.08),
                    y: 0.5 + (Math.random() * 0.16 - 0.08),
                  },
                ]);
                setActiveTool('none');
              }}
              className="text-xl hover:scale-125 transition-transform cursor-pointer px-1"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {/* Center Interactive Canvas Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 overflow-hidden relative">
        {!imgEl ? (
          <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
        ) : (
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`max-w-full max-h-full rounded-xl shadow-2xl touch-none ${
              activeTool === 'draw' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
            }`}
          />
        )}

        {/* Text Entry Modal Overlay */}
        {showTextInput && (
          <form
            onSubmit={handleAddText}
            className="absolute inset-0 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center p-4 gap-4 z-30"
          >
            <input
              type="text"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder="Type text to place on photo..."
              autoFocus
              className="w-full max-w-md text-center text-xl font-bold bg-transparent border-b-2 border-white/40 focus:border-emerald-400 outline-none py-2"
              style={{ color: activeColor }}
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowTextInput(false);
                  setActiveTool('none');
                }}
                className="px-4 py-2 rounded-full bg-white/15 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-emerald-500 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" /> Done
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Bottom Caption + Target Recipient + WhatsApp Green Send Button */}
      <div className="px-3 sm:px-5 pb-4 pt-2 bg-gradient-to-t from-black via-black/90 to-transparent space-y-2.5 shrink-0 pb-safe">
        <div className="flex items-center gap-2 max-w-3xl mx-auto">
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleConfirmSend();
              }
            }}
            placeholder="Add a caption..."
            className="flex-1 bg-[#1F2C34] text-white placeholder:text-slate-400 text-sm px-4 py-3 rounded-full border border-white/10 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
          />
          <button
            type="button"
            onClick={handleConfirmSend}
            disabled={sending}
            className="w-12 h-12 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-lg cursor-pointer active:scale-95 transition-all disabled:opacity-50 shrink-0"
            title="Send photo"
            aria-label="Send photo"
          >
            {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5 ml-0.5" />}
          </button>
        </div>

        <div className="max-w-3xl mx-auto flex items-center justify-between text-xs text-slate-300 px-1">
          <span className="px-3 py-1 rounded-full bg-white/10 font-semibold truncate max-w-[70%]">
            {targetLabel}
          </span>
          <span className="text-[11px] text-slate-400">
            {hdMode ? 'HD Quality' : 'Standard'} · Drag text/emoji to move
          </span>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(editorContent, document.body) : editorContent;
};
