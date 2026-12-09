// Reels Studio v3.1 — Clean Local Python Runtime & ML Package Discovery (MIT, zero external deps)
// Discovers user-installed Python virtualenvs dynamically without hardcoding private paths.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { whichBin } from './exec.mjs';
import { REPO_ROOT } from './kernel.mjs';

function listVenvPythonCandidates(extraEnvVars = []) {
  const seen = new Set();
  const out = [];
  const pushIfFile = (candidate) => {
    if (!candidate) return;
    const abs = path.resolve(candidate);
    if (seen.has(abs)) return;
    try {
      const st = fs.statSync(abs);
      if (st.isFile()) {
        seen.add(abs);
        out.push(abs);
      }
    } catch {}
  };

  for (const envName of [...extraEnvVars, 'REELS_STUDIO_PYTHON', 'VIRTUAL_ENV']) {
    const raw = process.env[envName];
    if (!raw) continue;
    if (envName === 'VIRTUAL_ENV') {
      pushIfFile(path.join(raw, 'bin', 'python'));
      pushIfFile(path.join(raw, 'bin', 'python3'));
    } else {
      pushIfFile(raw);
    }
  }

  const baseDirs = [REPO_ROOT, process.cwd()];
  for (const dir of baseDirs) {
    for (const sub of ['.venv', 'venv']) {
      pushIfFile(path.join(dir, sub, 'bin', 'python'));
      pushIfFile(path.join(dir, sub, 'bin', 'python3'));
    }
  }

  // Scan sibling workspaces next to REPO_ROOT (one level deep) for pre-provisioned project venvs
  try {
    const parentDir = path.dirname(REPO_ROOT);
    for (const entry of fs.readdirSync(parentDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      for (const sub of ['.venv', 'venv']) {
        pushIfFile(path.join(parentDir, entry.name, sub, 'bin', 'python'));
      }
    }
  } catch {}

  const home = os.homedir();
  for (const rel of [
    '.local/share/reels-studio/venv/bin/python',
    '.reels-studio/venv/bin/python',
    '.venv/bin/python',
    'venv/bin/python',
  ]) {
    pushIfFile(path.join(home, rel));
  }

  const sysPy = whichBin(['python3', 'python']);
  if (sysPy) pushIfFile(sysPy);

  return out;
}

function venvHasPackage(pythonBin, pkgDirNames) {
  const names = Array.isArray(pkgDirNames) ? pkgDirNames : [pkgDirNames];
  const binDir = path.dirname(pythonBin);
  const envRoot = path.dirname(binDir);
  const libDir = path.join(envRoot, 'lib');

  try {
    if (fs.existsSync(libDir)) {
      for (const entry of fs.readdirSync(libDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !entry.name.startsWith('python')) continue;
        const sitePkgs = path.join(libDir, entry.name, 'site-packages');
        for (const name of names) {
          if (
            fs.existsSync(path.join(sitePkgs, name)) ||
            fs.existsSync(path.join(sitePkgs, `${name}.py`))
          ) {
            return true;
          }
        }
      }
    }
  } catch {}

  // Also check adjacent binary inside the same venv/bin (e.g. parakeet-mlx)
  for (const name of names) {
    if (fs.existsSync(path.join(binDir, name))) {
      return true;
    }
  }
  return false;
}

export function findPythonWithPackage(pkgDirNames, extraEnvVars = []) {
  const candidates = listVenvPythonCandidates(extraEnvVars);
  for (const pyBin of candidates) {
    if (venvHasPackage(pyBin, pkgDirNames)) {
      return pyBin;
    }
  }
  return null;
}

export function findVenvBinary(binNames, extraEnvVars = []) {
  const names = Array.isArray(binNames) ? binNames : [binNames];
  const direct = whichBin(names);
  if (direct) return direct;

  const candidates = listVenvPythonCandidates(extraEnvVars);
  for (const pyBin of candidates) {
    const binDir = path.dirname(pyBin);
    for (const name of names) {
      const candidate = path.join(binDir, name);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {}
    }
  }
  return null;
}

export function detectLocalMlRuntimes() {
  const vieneuPy = findPythonWithPackage(['vieneu'], ['REELS_STUDIO_VIENEU_PYTHON', 'VIENEU_PYTHON']);
  const fasterWhisperPy = findPythonWithPackage(['faster_whisper'], ['REELS_STUDIO_ASR_PYTHON']);
  const parakeetBin = findVenvBinary(['parakeet-mlx'], ['REELS_STUDIO_ASR_PYTHON']);
  const parakeetPy = findPythonWithPackage(['parakeet_mlx'], ['REELS_STUDIO_ASR_PYTHON']);
  const opencvPy = findPythonWithPackage(['cv2'], ['REELS_STUDIO_VISION_PYTHON']);
  const onnxPy = findPythonWithPackage(['onnxruntime'], ['REELS_STUDIO_VISION_PYTHON']);
  const rembgPy = findPythonWithPackage(['rembg'], ['REELS_STUDIO_VISION_PYTHON']);
  const demucsBin = findVenvBinary(['demucs'], ['REELS_STUDIO_AUDIO_PYTHON']);
  const manimBin = findVenvBinary(['manim'], ['REELS_STUDIO_MANIM_PYTHON']);
  const blenderBin = whichBin(['blender']);

  const hfCacheDir = path.join(os.homedir(), '.cache', 'huggingface', 'hub');
  const vieneuCached = fs.existsSync(path.join(hfCacheDir, 'models--pnnbao-ump--VieNeu-TTS-v3-Turbo'));

  return {
    'vieneu-tts': {
      available: Boolean(vieneuPy),
      path: vieneuPy,
      model_cached: vieneuCached,
      sample_rate: 48000,
    },
    'faster-whisper': {
      available: Boolean(fasterWhisperPy),
      path: fasterWhisperPy,
    },
    'parakeet-mlx': {
      available: Boolean(parakeetBin || parakeetPy),
      path: parakeetBin || parakeetPy,
    },
    opencv: {
      available: Boolean(opencvPy),
      path: opencvPy,
    },
    onnxruntime: {
      available: Boolean(onnxPy),
      path: onnxPy,
    },
    rembg: {
      available: Boolean(rembgPy),
      path: rembgPy,
    },
    demucs: {
      available: Boolean(demucsBin),
      path: demucsBin,
    },
    manim: {
      available: Boolean(manimBin),
      path: manimBin,
    },
    blender: {
      available: Boolean(blenderBin),
      path: blenderBin,
    },
  };
}
