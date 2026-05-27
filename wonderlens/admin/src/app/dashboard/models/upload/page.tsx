'use client';

import { useState, useRef, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { doc, updateDoc } from 'firebase/firestore';
import { db, storage } from '@/lib/firebase';
import { Upload, FileBox, CheckCircle, AlertCircle, ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export default function UploadModelPage() {
  const searchParams = useSearchParams();
  const monumentId = searchParams.get('monumentId') || '';

  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [modelUrl, setModelUrl] = useState('');
  const [manualMonumentId, setManualMonumentId] = useState(monumentId);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped && (dropped.name.endsWith('.glb') || dropped.name.endsWith('.gltf'))) {
      setFile(dropped);
    } else {
      alert('Only GLB/GLTF files are supported');
    }
  }, []);

  const handleUpload = async () => {
    if (!file || !manualMonumentId) return;
    setUploading(true);
    setStatus('uploading');
    setProgress(0);

    try {
      const ext = file.name.split('.').pop();
      const storageRef = ref(storage, `models/${manualMonumentId}/model.${ext}`);
      const task = uploadBytesResumable(storageRef, file);

      task.on('state_changed',
        (snapshot) => {
          setProgress((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
        },
        (error) => {
          console.error('Upload error:', error);
          setStatus('error');
          setUploading(false);
        },
        async () => {
          const url = await getDownloadURL(task.snapshot.ref);
          await updateDoc(doc(db, 'monuments', manualMonumentId), {
            modelUrl: url,
            updatedAt: new Date(),
          });
          setModelUrl(url);
          setStatus('success');
          setUploading(false);
        }
      );
    } catch (e) {
      setStatus('error');
      setUploading(false);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5 animate-fade-in-up">
      <div className="flex items-center gap-3">
        <Link href="/dashboard/monuments" className="btn-secondary px-2 py-2">
          <ArrowLeft size={16} />
        </Link>
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'hsl(210 20% 95%)' }}>Upload 3D Model</h1>
          <p className="text-sm" style={{ color: 'hsl(210 10% 45%)' }}>
            Upload a GLB or GLTF model for AR visualization
          </p>
        </div>
      </div>

      <div className="glass-card p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>
            Monument ID *
          </label>
          <input
            className="input-field"
            placeholder="Paste monument ID here..."
            value={manualMonumentId}
            onChange={e => setManualMonumentId(e.target.value)}
          />
        </div>

        {/* Drop Zone */}
        <div
          className={`upload-zone ${dragging ? 'drag-over' : ''}`}
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".glb,.gltf"
            className="hidden"
            onChange={e => e.target.files?.[0] && setFile(e.target.files[0])}
          />
          {file ? (
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center"
                   style={{ background: 'hsl(258 90% 65% / 0.2)' }}>
                <FileBox size={24} style={{ color: 'hsl(258 90% 75%)' }} />
              </div>
              <div className="text-left">
                <p className="text-sm font-medium" style={{ color: 'hsl(210 20% 95%)' }}>{file.name}</p>
                <p className="text-xs" style={{ color: 'hsl(210 10% 45%)' }}>{formatSize(file.size)}</p>
              </div>
            </div>
          ) : (
            <div>
              <Upload size={32} className="mx-auto mb-3" style={{ color: 'hsl(210 10% 45%)' }} />
              <p className="text-sm font-medium" style={{ color: 'hsl(210 20% 95%)' }}>
                Drop your 3D model here
              </p>
              <p className="text-xs mt-1" style={{ color: 'hsl(210 10% 45%)' }}>
                GLB or GLTF format · Max 200MB
              </p>
            </div>
          )}
        </div>

        {/* Progress */}
        {status === 'uploading' && (
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span style={{ color: 'hsl(210 15% 65%)' }}>Uploading...</span>
              <span style={{ color: 'hsl(258 90% 75%)' }}>{progress.toFixed(0)}%</span>
            </div>
            <div className="h-2 rounded-full" style={{ background: 'hsl(220 15% 18%)' }}>
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${progress}%`,
                  background: 'linear-gradient(90deg, hsl(258 90% 65%), hsl(195 100% 55%))'
                }}
              />
            </div>
          </div>
        )}

        {status === 'success' && (
          <div className="flex items-start gap-3 p-3 rounded-xl"
               style={{ background: 'hsl(142 76% 45% / 0.1)', border: '1px solid hsl(142 76% 45% / 0.3)' }}>
            <CheckCircle size={18} style={{ color: 'hsl(142 76% 55%)' }} />
            <div>
              <p className="text-sm font-medium" style={{ color: 'hsl(142 76% 65%)' }}>Model uploaded successfully!</p>
              <p className="text-xs mt-0.5 break-all" style={{ color: 'hsl(210 10% 45%)' }}>{modelUrl}</p>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="flex items-center gap-3 p-3 rounded-xl"
               style={{ background: 'hsl(0 84% 60% / 0.1)', border: '1px solid hsl(0 84% 60% / 0.3)' }}>
            <AlertCircle size={18} style={{ color: 'hsl(0 84% 65%)' }} />
            <p className="text-sm" style={{ color: 'hsl(0 84% 70%)' }}>Upload failed. Please try again.</p>
          </div>
        )}

        <button
          onClick={handleUpload}
          disabled={!file || !manualMonumentId || uploading}
          className="btn-primary w-full justify-center py-3"
        >
          {uploading ? (
            <span className="flex items-center gap-2">
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              Uploading {progress.toFixed(0)}%...
            </span>
          ) : (
            <><Upload size={16} /> Upload 3D Model</>
          )}
        </button>
      </div>
    </div>
  );
}
