import { buildDcpProfile } from '../../../filters/dcp';
import { loadLcp } from '../../../filters/lcp';
import React, { useEffect, useRef, useState } from 'react';
import { Camera, Aperture, Upload, X } from 'lucide-react';
import { StyledSelect } from '../../Common/StyledSelect';
import { Slider, type PanelProps } from './RawPanels';
import { calibrateLens, type LensEntry } from '../../../filters/rawLens';
import { packRawAsset, PROFILE_SIZE } from '../../../filters/rawAssets';
import { buildDisplayProof3DLut, inspectIccBytesWithLcms } from '../../../utils/colorManagement/lcmsService';
import {
  base64ToUint8Array,
  resolveCustomProfileBytes,
} from '../../../utils/colorManagement/colorSettingsStore';
import type { ColorManagementSettings, LayerColorProfileInfo } from '../../../utils/colorManagement/types';
import cameras from './catalog/cameras.json';
import first from './catalog/lenses-a.json';
import second from './catalog/lenses-n.json';
import { useI18n } from '../../../i18n/useI18n';

const bodies = new Map(cameras as [string, number][]);
const lenses = [...first, ...second] as LensEntry[];
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9.]/g, '');
const optics = (text: string) => normalize(text).replace(/^(canon|nikon|sony|fujifilm|olympus|panasonic)/, '');
const strength = [0, 100, 100, 1];

function Search({
  label,
  value,
  options,
  choose,
}: {
  label: string;
  value: string;
  options: string[];
  choose: (name: string) => void;
}) {
  const { tr } = useI18n();
  const [q, setQuery] = useState('');
  const filtered = q ? options.filter((name) => normalize(name).includes(normalize(q))) : [];
  return (
    <div className="relative">
      <div className="raw-muted mb-1">{label}</div>
      <div className="flex gap-1">
        <input
          type="text"
          className="min-w-0 flex-1"
          aria-label={label}
          value={q}
          placeholder={value || tr('Buscar…', 'Search…')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtered.length === 1) {
              choose(filtered[0]);
              setQuery('');
            }
          }}
        />
        {(value || q) && (
          <button
            className="raw-btn"
            aria-label={tr('Quitar ', 'Remove ') + label}
            onClick={() => {
              if (!q) choose('');
              setQuery('');
            }}
          >
            <X size={14} />
          </button>
        )}
      </div>
      {q && (
        <div className="raw-results">
          {filtered.slice(0, 60).map((name) => (
            <button
              key={name}
              onClick={() => {
                choose(name);
                setQuery('');
              }}
            >
              {name}
            </button>
          ))}
          {!filtered.length && <span className="raw-muted">{tr('Sin coincidencias', 'No matches')}</span>}
          {filtered.length > 60 && <span className="raw-muted">{tr('Refina la búsqueda', 'Refine search')}</span>}
        </div>
      )}
    </div>
  );
}

type Props = PanelProps & {
  info?: LayerColorProfileInfo;
  settings: ColorManagementSettings;
  working: string;
  workingIcc?: string;
  surfaceId?: string;
};
export default function Profiles({ d, patch, info, settings, working, workingIcc, surfaceId }: Props) {
  const { tr } = useI18n();
  const exif = info?.cameraExif;
  const camera = typeof exif?.camera === 'string' ? exif.camera : '';
  const lens = typeof exif?.lens === 'string' ? exif.lens : '';
  const mm = typeof exif?.focal === 'number' && Number.isFinite(exif.focal) ? exif.focal : 0;
  const known = (camera && [...bodies.keys()].find((name) => normalize(name) === normalize(camera))) || '';
  const [manual, setManual] = useState(known);
  const p = d.lensProfile,
    color = d.cameraProfile;
  const body = p?.camera ?? manual;
  const lensFile = useRef<HTMLInputElement>(null);
  const [lensError, setLensError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const current = useRef(d);
  current.current = d;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const profiles = (settings.customProfiles ?? []).filter((profile) => profile.colorSpace === 'RGB');
  async function loadProfile(input: File | string, name: string) {
    setError('');
    setPending(true);
    const initial = current.current;
    try {
      if (typeof input !== 'string' && input.size > 8 * 1024 * 1024) throw new Error(tr('El perfil supera 8 MB.', 'Profile exceeds 8 MB.'));
      const bytes =
        typeof input === 'string' ? base64ToUint8Array(input) : new Uint8Array(await input.arrayBuffer());
      if (bytes && typeof input !== 'string' && /\.dcp$/i.test(name)) {
        if (resolveCustomProfileBytes(working, settings.customProfiles, workingIcc))
          throw new Error(tr('El DCP requiere un espacio RGB integrado.', 'DCP requires a built-in RGB space.'));
        const cameraProfile = buildDcpProfile(bytes, name, working, info?.cameraInput);
        if (alive.current && current.current === initial) patch({ cameraProfile });
        return;
      }
      if (!bytes || bytes.length < 128 || String.fromCharCode(...bytes.subarray(36, 40)) !== 'acsp')
        throw new Error(tr('Archivo ICC no válido.', 'Invalid ICC file.'));
      const profile = await inspectIccBytesWithLcms(bytes);
      if (profile?.colorSpace !== 'RGB') throw new Error(tr('Elige un perfil ICC de entrada RGB.', 'Choose an RGB input ICC profile.'));
      const lut = await buildDisplayProof3DLut({
        size: PROFILE_SIZE,
        workingSpec: { id: 'camera', iccBytes: bytes },
        displaySpec: {
          id: working,
          iccBytes: resolveCustomProfileBytes(working, settings.customProfiles, workingIcc),
        },
        intent: settings.renderingIntent,
        blackPointCompensation: settings.blackPointCompensation,
      });
      if (!lut.usedLittleCms) throw new Error(tr('No se pudo convertir el perfil.', 'Could not convert profile.'));
      if (alive.current && current.current === initial)
        patch({ cameraProfile: { name: name.slice(0, 100), amount: 100, data: packRawAsset(lut.data) } });
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : tr('No se pudo leer el perfil.', 'Could not read profile.'));
    } finally {
      if (alive.current) setPending(false);
    }
  }
  async function exportHdr() {
    setError('');
    setPending(true);
    try {
      const { surfaceStore } = await import('../../../engine/SurfaceStore');
      const { exportProfileExr } = await import('../../../filters/rawHdrExport');
      if (!alive.current || d !== current.current) return;
      const source = surfaceId && surfaceStore.get(surfaceId);
      if (!source) throw new Error(tr('Capa de origen no disponible.', 'Source layer unavailable.'));
      const bytes = exportProfileExr(source, d);
      const link = document.createElement('a');
      link.download = 'Camaleon-HDR.exr';
      link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: 'image/x-exr' }));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : tr('No se pudo exportar el EXR.', 'Could not export EXR.'));
    } finally {
      if (alive.current) setPending(false);
    }
  }
  async function openLens(input: File) {
    setLensError('');
    setPending(true);
    const initial = current.current;
    try {
      if (input.size > 4 * 1024 * 1024) throw new Error(tr('El LCP supera 4 MB.', 'LCP exceeds 4 MB.'));
      const lensProfile = loadLcp(await input.text(), input.name, exif);
      if (alive.current && current.current === initial) patch({ lensProfile });
    } catch (err) {
      if (alive.current) setLensError(err instanceof Error ? err.message : tr('No se pudo leer el LCP.', 'Could not read LCP.'));
    } finally {
      if (alive.current) setPending(false);
    }
  }
  function lookup(name: string, cameraName: string) {
    const crop = bodies.get(cameraName);
    return lenses
      .filter(([model]) => model === name)
      .sort((a, b) => (crop ? Math.abs(a[1] - crop) - Math.abs(b[1] - crop) : a[1] - b[1]))[0];
  }
  function apply(name: string, cameraName = body, focal = mm) {
    setManual(cameraName);
    const entry = lookup(name, cameraName);
    if (!entry) {
      if (p) patch({ lensProfile: undefined });
      return;
    }
    const next = calibrateLens(entry, focal, cameraName, bodies.get(cameraName));
    patch({ lensProfile: { ...next, amount: p?.amount ?? 100 } });
  }
  const names = [...new Set(lenses.map((row) => row[0]))];
  const matches = lens ? names.filter((name) => optics(name) === optics(lens)) : [];
  const automatic = matches.length === 1 ? lookup(matches[0], known) : null;
  const range = automatic?.[3];
  const canMatch =
    automatic &&
    (!known || bodies.get(known)! >= automatic[1] * 0.95) &&
    range &&
    (range.length === 1 ? !mm || Math.abs(range[0][0] - mm) < 1 : mm >= range[0][0] && mm <= range.at(-1)![0]);
  const rows = p?.lcp?.rows ?? (p && lookup(p.name, p.camera)?.[3]);
  return (
    <div className="raw-profiles p-4">
      <div className="flex items-center gap-2 font-semibold">
        <Camera size={15} />
        {tr('Color de cámara', 'Camera color')}
      </div>
      <div className="raw-muted">
        {camera || tr('Cámara sin identificar', 'Unidentified camera')}
        {info?.profileName ? ' · ' + info.profileName : ''}
      </div>
      <input
        type="file"
        ref={file}
        className="hidden"
        data-testid="raw-icc-file"
        accept=".icc,.icm,.dcp"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void loadProfile(f, f.name);
        }}
      />
      <button className="raw-btn" disabled={pending} onClick={() => file.current?.click()}>
        <Upload size={14} />
        {pending ? tr('Leyendo…', 'Reading…') : tr('Cargar ICC / ICM / DCP', 'Load ICC / ICM / DCP')}
      </button>
      {profiles.length > 0 && (
        <StyledSelect
          ariaLabel={tr('Perfiles RGB guardados', 'Saved RGB profiles')}
          value=""
          disabled={pending}
          placeholder={tr('Perfiles RGB guardados', 'Saved RGB profiles')}
          options={profiles.map((item) => ({ label: item.name, value: item.id }))}
          onChange={(id) => {
            const item = profiles.find((option) => option.id === id);
            if (item) void loadProfile(item.base64, item.name);
          }}
        />
      )}
      {error && (
        <span role="alert" className="text-red-400">
          {error}
        </span>
      )}
      {color && (
        <>
          <div className="flex items-center justify-between">
            <span className="truncate">{color.name}</span>
            <button
              className="raw-btn"
              aria-label={tr('Quitar perfil de color', 'Remove color profile')}
              onClick={() => patch({ cameraProfile: undefined })}
            >
              <X size={14} />
            </button>
          </div>
          {color.dcp && (
            <span className="raw-muted" data-testid="raw-dcp-mode">
              {color.dcp === 'sensor'
                ? tr('DCP · Calibración de sensor', 'DCP · Sensor calibration')
                : tr('DCP · Color RGB sin matriz de sensor', 'DCP · RGB color without sensor matrix')}
            </span>
          )}
          {color.weights && (
            <span className="raw-muted" data-testid="raw-illuminants">
              {tr('3 iluminantes', '3 illuminants')} · {color.weights.map((w) => Math.round(100 * w) + '%').join(' / ')}
            </span>
          )}
          {color.hdr && (
            <>
              <span className="raw-muted" data-testid="raw-hdr">
                HDR{color.hdr.hint > 0 ? ' · ' + Number(color.hdr.hint.toPrecision(3)) + tr(' × blanco', ' × white') : ''}
              </span>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={color.hdr.compress}
                  onChange={(e) =>
                    patch({ cameraProfile: { ...color, hdr: { ...color.hdr!, compress: e.target.checked } } })
                  }
                />
                {tr('Comprimir luces en SDR', 'Compress highlights in SDR')}
              </label>
              {surfaceId && (
                <button
                  className="raw-btn"
                  disabled={pending}
                  onClick={exportHdr}
                  title={tr(
                    'Capa original con perfil, exposición y balance de blancos. Sin otros ajustes.',
                    'Original layer with profile, exposure, and white balance. No other adjustments.'
                  )}
                >
                  {tr('EXR lineal · Perfil y exposición', 'Linear EXR · Profile & exposure')}
                </button>
              )}
            </>
          )}
          <Slider
            id="profile-amount"
            label={tr('Intensidad', 'Amount')}
            value={color.amount}
            spec={strength}
            change={(amount) => patch({ cameraProfile: { ...color, amount } })}
          />
        </>
      )}
      <div className="flex items-center gap-2 font-semibold pt-3 border-t border-[var(--line)]">
        <Aperture size={15} />
        {tr('Corrección de lente', 'Lens correction')}
      </div>
      <input
        type="file"
        ref={lensFile}
        className="hidden"
        data-testid="raw-lcp-file"
        accept=".lcp"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void openLens(f);
        }}
      />
      <button className="raw-btn" disabled={pending} onClick={() => lensFile.current?.click()}>
        <Upload size={14} />
        {tr('Cargar LCP', 'Load LCP')}
      </button>
      {lensError && (
        <span role="alert" className="text-red-400">
          {lensError}
        </span>
      )}
      {!!lens && (
        <span className="raw-muted">
          {lens}
          {mm ? ' · ' + mm + ' mm' : ''}
        </span>
      )}
      <button
        className="raw-btn"
        data-testid="raw-match"
        disabled={!canMatch}
        onClick={() => apply(matches[0], known, mm)}
      >
        {canMatch
          ? tr('Usar perfil EXIF', 'Use EXIF profile')
          : lens
          ? tr('Sin perfil EXIF compatible', 'No compatible EXIF profile')
          : tr('Sin lente en EXIF', 'No lens in EXIF')}
      </button>
      {p?.lcp ? (
        <div className="flex items-center justify-between">
          <span className="truncate">LCP · {p.camera || p.name}</span>
          <button
            className="raw-btn"
            aria-label={tr('Quitar perfil LCP', 'Remove LCP profile')}
            onClick={() => patch({ lensProfile: undefined })}
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <>
          <Search
            label={tr('Cámara', 'Camera')}
            value={body}
            options={[...bodies.keys()]}
            choose={(v) => apply(p?.name ?? '', v, p?.focal)}
          />
          <Search label={tr('Lente', 'Lens')} value={p?.name ?? ''} options={names} choose={(v) => apply(v)} />
        </>
      )}
      {p && (
        <>
          <div className="raw-muted">
            {p.name} · {p.focal} mm · ×{p.cameraCrop.toFixed(2)}
          </div>
          {p.cameraCrop < p.crop * 0.95 && (
            <span className="raw-muted">{tr('Calibración para un sensor más pequeño.', 'Calibration for a smaller sensor.')}</span>
          )}
          {rows && rows.length > 1 && (
            <Slider
              id="lens-focal"
              label={tr('Distancia focal (mm)', 'Focal length (mm)')}
              value={p.focal}
              spec={[rows[0][0], rows.at(-1)![0], rows[0][0], 0.1]}
              change={(v) => (p.lcp ? patch({ lensProfile: { ...p, focal: v } }) : apply(p.name, body, v))}
            />
          )}
          {p.lcp && p.lcp.rows.some((r) => r[41]) && (
            <Slider
              id="lens-ca"
              label={tr('Aberración cromática', 'Chromatic aberration')}
              value={p.lcp.chromatic}
              spec={strength}
              change={(chromatic) => patch({ lensProfile: { ...p, lcp: { ...p.lcp!, chromatic } } })}
            />
          )}
          {p.lcp && p.lcp.rows.some((r) => r.slice(14, 17).some(Boolean)) && (
            <Slider
              id="lens-vignette"
              label={tr('Viñeteado', 'Vignetting')}
              value={p.lcp.vignette}
              spec={strength}
              change={(vignette) => patch({ lensProfile: { ...p, lcp: { ...p.lcp!, vignette } } })}
            />
          )}
          {(!p.lcp || p.lcp.fisheye || p.lcp.rows.some((r) => r.slice(5, 10).some(Boolean))) && (
            <Slider
              id="lens-amount"
              label={tr('Distorsión', 'Distortion')}
              value={p.amount}
              spec={strength}
              change={(amount) => patch({ lensProfile: { ...p, amount } })}
            />
          )}
        </>
      )}
      {!p?.lcp && (
        <a
          className="raw-muted"
          href="https://github.com/lensfun/lensfun/tree/f6becae1fff2016dd4efeaef9373b4d43b995a4c/data/db"
          target="_blank"
          rel="noreferrer"
        >
          {tr('Datos adaptados de Lensfun · CC BY-SA 3.0', 'Data adapted from Lensfun · CC BY-SA 3.0')}
        </a>
      )}
    </div>
  );
}
