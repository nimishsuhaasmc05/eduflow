import React from 'react';
import { useWebcamFaceMesh } from '../../hooks/useWebcamFaceMesh';
import { Camera, ShieldCheck, Play, Square, AlertTriangle, RefreshCw } from 'lucide-react';

export const WebcamMonitor: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const {
    videoRef,
    canvasRef,
    status,
    fps,
    landmarkCount,
    errorMessage,
    cameraAvailable,
    recoveryPrompt,
    isTabHidden,
    startWebcam,
    stopWebcam,
  } = useWebcamFaceMesh();

  const isConnected = status === 'CONNECTED';
  const isInitializing = status === 'INITIALIZING';
  const isPermissionDenied = status === 'PERMISSION_DENIED';
  const isInsecureContext = status === 'INSECURE_CONTEXT';
  const isError = status === 'ERROR';

  if (compact) {
    return (
      <div className="relative rounded-xl overflow-hidden border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] shadow-xl w-44 sm:w-48 aspect-video">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover transform -scale-x-100 ${
            !isConnected ? 'hidden' : 'block'
          }`}
        />
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 w-full h-full object-cover pointer-events-none transform -scale-x-100 ${
            !isConnected ? 'hidden' : 'block'
          }`}
        />

        {!isConnected && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-2 text-center bg-[#FAF6EE]/95 dark:bg-[#121413]/95 space-y-1">
            <Camera className="w-5 h-5 text-[#5C6660] dark:text-[#A39B8E]" />
            <span className="text-[10px] font-mono text-[#2D3632] dark:text-[#E5DCCD]">
              {recoveryPrompt ? 'Camera Ready' : !cameraAvailable ? 'No Camera' : 'Webcam Sensor'}
            </span>
            <button
              type="button"
              onClick={startWebcam}
              className="px-2.5 py-1 rounded-lg bg-[#E76F45] text-[#FAF6EE] dark:bg-[#E6A65D] dark:text-[#121413] font-bold text-[10px] hover:bg-[#D45B32] dark:hover:bg-[#D9A441] transition-colors shadow-sm"
            >
              {recoveryPrompt ? 'Resume Camera' : 'Start Camera'}
            </button>
          </div>
        )}

        {isConnected && (
          <div className="absolute top-1 left-1 right-1 flex items-center justify-between text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#121413]/80 backdrop-blur-sm text-[#F4EBDD]">
            <span className="flex items-center space-x-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>{fps} FPS</span>
            </span>
            <button
              type="button"
              onClick={stopWebcam}
              className="text-rose-400 hover:text-rose-300 text-[9px] font-bold px-1"
              title="Stop camera"
              aria-label="Stop camera"
            >
              ✕ Stop
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl p-5 bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] relative overflow-hidden space-y-4 shadow-sm">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5">
          <Camera className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
          <div>
            <h3 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD] flex flex-wrap items-center gap-2">
              <span>Webcam MediaPipe Face Mesh Sensor</span>
              <span className="text-[10px] bg-[#253B35]/10 dark:bg-[#E6A65D]/15 text-[#253B35] dark:text-[#E6A65D] border border-[#253B35]/20 dark:border-[#E6A65D]/30 px-2 py-0.5 rounded-full inline-flex items-center space-x-1">
                <ShieldCheck className="w-3 h-3" />
                <span>100% Client-Side</span>
              </span>
            </h3>
          </div>
        </div>

        {/* Start / Stop Action Button */}
        <div>
          {isConnected || isInitializing ? (
            <button
              type="button"
              onClick={stopWebcam}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 hover:bg-rose-500/25 transition-all flex items-center space-x-2"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop Camera</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={startWebcam}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#253B35] text-[#FAF6EE] hover:bg-[#1D2421] dark:bg-[#E6A65D] dark:text-[#121413] dark:hover:bg-[#D9A441] transition-all flex items-center space-x-2 shadow-sm"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{isPermissionDenied || isInsecureContext || isError ? 'Retry Camera' : 'Start Camera'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Video Stream & Canvas Container */}
      <div className="relative w-full aspect-video bg-[#EFE3D0]/60 dark:bg-[#121413] rounded-xl overflow-hidden border border-[#D5C5AE] dark:border-[#2C312E] flex items-center justify-center shadow-inner">
        {/* HTML5 Live Video Stream */}
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover transform -scale-x-100 ${
            !isConnected ? 'hidden' : 'block'
          }`}
        />

        {/* Real-time MediaPipe Canvas Overlay */}
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 w-full h-full object-cover pointer-events-none transform -scale-x-100 ${
            !isConnected ? 'hidden' : 'block'
          }`}
        />

        {/* Offline Initial State / Recovery Prompt Banner */}
        {status === 'OFFLINE' && (
          <div className="text-center p-8 space-y-3 max-w-sm">
            <div className="w-14 h-14 rounded-full bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] flex items-center justify-center mx-auto text-[#5C6660] dark:text-[#A39B8E] shadow-sm">
              <Camera className="w-7 h-7" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-[#1D2421] dark:text-[#F4EBDD]">
                {recoveryPrompt ? 'Camera Ready to Resume' : !cameraAvailable ? 'No Camera Detected' : 'Webcam Sensor Ready'}
              </h4>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1">
                {recoveryPrompt
                  ? recoveryPrompt
                  : !cameraAvailable
                  ? 'Connect a webcam and click Start Camera when ready. Learning continues normally without a camera.'
                  : errorMessage || 'Click "Start Camera" to request browser camera access and render MediaPipe 3D Face Mesh landmarks.'}
              </p>
            </div>
          </div>
        )}

        {/* Initializing Spinner State */}
        {isInitializing && (
          <div className="text-center p-8 space-y-3" role="status" aria-live="polite">
            <RefreshCw className="w-8 h-8 text-[#E76F45] dark:text-[#E6A65D] animate-spin mx-auto" />
            <p className="text-xs font-semibold text-[#1D2421] dark:text-[#F4EBDD]">
              Accessing browser camera & initializing MediaPipe Face Mesh...
            </p>
          </div>
        )}

        {/* Insecure Context Warning Banner */}
        {isInsecureContext && (
          <div role="alert" className="text-center p-6 space-y-3 max-w-md bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D9A441]/50 rounded-2xl shadow-md">
            <div className="w-12 h-12 rounded-full bg-[#D9A441]/15 text-[#D9A441] border border-[#D9A441]/30 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-[#1D2421] dark:text-[#E6A65D]">Secure Context Required</h4>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1 leading-relaxed">
                {errorMessage}
              </p>
              <p className="text-[11px] text-[#2D3632] dark:text-[#E5DCCD] mt-2 bg-[#EFE3D0] dark:bg-[#121413] p-2 rounded-lg border border-[#D5C5AE] dark:border-[#2C312E] text-left font-mono">
                Fix: Open the application in your browser at <strong>http://localhost:5174</strong> instead of the LAN IP.
              </p>
            </div>
          </div>
        )}

        {/* Graceful Permission Denied Warning Banner */}
        {isPermissionDenied && (
          <div role="alert" className="text-center p-6 space-y-3 max-w-md bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-rose-500/40 rounded-2xl shadow-md">
            <div className="w-12 h-12 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-rose-700 dark:text-rose-300">Camera Permission Denied</h4>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1 leading-relaxed">
                {errorMessage || 'Browser camera access was denied or blocked.'}
              </p>
              <p className="text-[11px] text-[#2D3632] dark:text-[#A39B8E] mt-2 bg-[#EFE3D0] dark:bg-[#121413] p-2 rounded-lg border border-[#D5C5AE] dark:border-[#2C312E] text-left font-mono">
                To fix: Click the lock icon next to the browser URL address bar and allow <strong>Camera</strong> permissions, then click Retry.
              </p>
            </div>
            <button
              type="button"
              onClick={startWebcam}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 transition-all inline-flex items-center space-x-1.5 shadow-sm"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Permission</span>
            </button>
          </div>
        )}

        {/* Generic Error Banner */}
        {isError && (
          <div role="alert" className="text-center p-6 space-y-3 max-w-md bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D9A441]/50 rounded-2xl shadow-md">
            <div className="w-12 h-12 rounded-full bg-[#D9A441]/15 text-[#D9A441] border border-[#D9A441]/30 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-[#1D2421] dark:text-[#E6A65D]">Webcam Connection Error</h4>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1">{errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={startWebcam}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#E76F45] text-[#FAF6EE] hover:bg-[#D45B32] dark:bg-[#E6A65D] dark:text-[#121413] dark:hover:bg-[#D9A441] transition-all inline-flex items-center space-x-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Connection</span>
            </button>
          </div>
        )}

        {/* Connected Live Status & FPS HUD Badge Overlay */}
        {isConnected && (
          <div className="absolute top-3 left-3 flex items-center space-x-2 z-10">
            <div className="bg-[#121413]/85 backdrop-blur-md border border-[#2C312E] rounded-lg px-3 py-1.5 flex items-center space-x-2 text-[11px] font-mono shadow-md">
              <span className={`w-2 h-2 rounded-full ${isTabHidden ? 'bg-[#D9A441]' : 'bg-emerald-400 animate-ping'}`}></span>
              <span className={`${isTabHidden ? 'text-[#E6A65D]' : 'text-emerald-400'} font-bold`}>
                {isTabHidden ? 'PAUSED (TAB HIDDEN)' : 'CONNECTED'}
              </span>
              <span className="text-[#5C6660]">|</span>
              <span className="text-[#E6A65D] font-bold">{fps} FPS</span>
              <span className="text-[#5C6660]">|</span>
              <span className="text-[#F4EBDD]">{landmarkCount} Landmarks</span>
            </div>
          </div>
        )}
      </div>

      {/* Connection Details Footer */}
      <div className="grid grid-cols-3 gap-3 text-center text-xs">
        <div className="bg-[#EFE3D0]/60 dark:bg-[#121413] p-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E]">
          <span className="text-[10px] uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] block mb-0.5">Status</span>
          <span className={`font-bold ${
            isConnected ? 'text-[#253B35] dark:text-emerald-400' : isPermissionDenied ? 'text-rose-600 dark:text-rose-400' : 'text-[#5C6660] dark:text-[#A39B8E]'
          }`}>
            {status}
          </span>
        </div>
        <div className="bg-[#EFE3D0]/60 dark:bg-[#121413] p-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E]">
          <span className="text-[10px] uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] block mb-0.5">Frame Rate</span>
          <span className="font-bold text-[#E76F45] dark:text-[#E6A65D] font-mono">{fps} FPS</span>
        </div>
        <div className="bg-[#EFE3D0]/60 dark:bg-[#121413] p-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E]">
          <span className="text-[10px] uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] block mb-0.5">Landmarks</span>
          <span className="font-bold text-[#1D2421] dark:text-[#F4EBDD] font-mono">{landmarkCount} Mesh Points</span>
        </div>
      </div>
    </div>
  );
};
