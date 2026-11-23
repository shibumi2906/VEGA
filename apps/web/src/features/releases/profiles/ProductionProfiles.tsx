import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useState, useEffect } from 'react';
import {
  profileTemplate,
  paperSizesMm,
  testPrintProfile,
  productionProfileIssues,
  type ProductionProfile,
} from '@vega/domain/releases/profiles';
import { textRequest } from '../../collaboration/TextWorkspace';
interface Row {
  id: string;
  profile_id: string;
  version: number;
  document: ProductionProfile;
  canonical_hash: string;
}
const labels: Record<string, string> = {
  widthMm: 'Ширина PDF, мм',
  heightMm: 'Высота PDF, мм',
  trimWidthMm: 'Обрезная ширина, мм',
  trimHeightMm: 'Обрезная высота, мм',
  bleedMm: 'Вылеты, мм',
  safeMm: 'Безопасная зона, мм',
  ppi: 'Разрешение, PPI',
  minLineMm: 'Минимальная линия, мм',
  maxInkPercent: 'Суммарная краска, %',
  maxDurationSeconds: 'Максимальная длительность, с',
  widthPx: 'Ширина видео, пиксели',
  heightPx: 'Высота видео, пиксели',
  fpsNum: 'Числитель FPS',
  fpsDen: 'Знаменатель FPS',
  audioSampleRate: 'Частота аудио, Гц',
  pdfX: 'Версия PDF/X',
  'icc.name': 'Название ICC',
  'icc.sha256': 'SHA-256 ICC',
  outputIntent: 'OutputIntent',
  'printer.name': 'Типография',
  'printer.specificationVersion': 'Версия требований типографии',
  'printer.evidenceAssetVersionId': 'Файл требований типографии',
  FONTS_EMBEDDED_REQUIRED: 'Встраивание шрифтов обязательно',
  colorSpace: 'Цветовое пространство',
  marks: 'Метки реза',
};
export function ProductionProfiles({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/production-profiles`,
    [d, setD] = useState<ProductionProfile>(profileTemplate),
    [row, setRow] = useState<Row | null>(null),
    [items, setItems] = useState<{ id: string; label: string; version: number }[]>([]),
    [assets, setAssets] = useState<{ versionId: string; name: string; state: string }[]>([]),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    checks = productionProfileIssues(d);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setItems((await textRequest(base, csrf)).items);
    setAssets((await textRequest('/v1/resources?projectId=' + projectId, csrf)).items);
  }
  async function open(id: string) {
    const next = (await textRequest(base + '/' + id, csrf)) as Row;
    setRow(next);
    setD(next.document);
  }
  useEffect(() => {
    void run(refresh);
  }, [projectId, csrf]);
  function change(fn: (next: ProductionProfile) => void) {
    setD((old) => {
      const next = structuredClone(old);
      fn(next);
      return next;
    });
  }
  const parse = (value: string) => (value === '' ? null : Number(value));
  return (
    <section aria-label={ui('ui.5d4df7ee1e89')} data-testid="production-profiles">
      <h2>{ui('ui.8ebd915426c5')}</h2>
      <p role="status">{message}</p>
      <fieldset disabled={busy}>
        <legend>{ui('ui.275a74d50e72')}</legend>
        <select
          aria-label={ui('ui.08313d40321d')}
          value={row?.id ?? ''}
          onChange={(e) => void run(() => open(e.target.value))}
        >
          <option value="">{ui('ui.aaed1e96af70')}</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label} · {i.version}
            </option>
          ))}
        </select>
        <button
          onClick={() => {
            setRow(null);
            setD(profileTemplate());
          }}
        >
          {ui('ui.f6d21013d718')}
        </button>
        {(['A4', 'A5'] as const).map((format) => (
          <button
            key={format}
            onClick={() => {
              setRow(null);
              setD(testPrintProfile(format));
            }}
          >
            Тестовый профиль VEGA · {format}
          </button>
        ))}
        <button
          onClick={() => {
            setRow(null);
            setD({
              ...profileTemplate(),
              label: 'Цифровое изображение',
              digitalImage: { format: 'png', widthPx: 1600, heightPx: 2000 },
            });
          }}
        >
          Профиль цифрового изображения
        </button>
        {d.digitalImage && (
          <fieldset>
            <legend>Цифровое изображение</legend>
            <label>
              Формат файла
              <select
                value={d.digitalImage.format}
                onChange={(e) => {
                  const format = e.target.value as NonNullable<
                    ProductionProfile['digitalImage']
                  >['format'];
                  change((n) => {
                    n.digitalImage!.format = format;
                  });
                }}
              >
                <option value="png">PNG</option>
                <option value="jpeg">JPEG</option>
                <option value="webp">WebP</option>
              </select>
            </label>
            {(['widthPx', 'heightPx'] as const).map((key) => (
              <label key={key}>
                {key === 'widthPx' ? 'Ширина, пиксели' : 'Высота, пиксели'}
                <input
                  type="number"
                  min={1}
                  max={16000}
                  value={d.digitalImage![key]}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    change((n) => {
                      n.digitalImage![key] = value;
                    });
                  }}
                />
              </label>
            ))}
          </fieldset>
        )}
        {d.testPrint && (
          <fieldset>
            <legend>Параметры тестовой печати</legend>
            <label>
              Формат печатной страницы
              <select
                value={
                  Object.entries(paperSizesMm).find(
                    ([, size]) =>
                      size.width === d.size.trimWidthMm && size.height === d.size.trimHeightMm,
                  )?.[0] ?? ''
                }
                onChange={(e) => {
                  const format = e.target.value as keyof typeof paperSizesMm;
                  if (!format) return;
                  change((n) => {
                    const { width, height } = paperSizesMm[format];
                    const bleed = n.size.bleedMm ?? 0;
                    n.size = {
                      ...n.size,
                      trimWidthMm: width,
                      trimHeightMm: height,
                      widthMm: width + 2 * bleed,
                      heightMm: height + 2 * bleed,
                    };
                    n.label = n.label.replace(/ · A[45]$/, ' · ' + format);
                  });
                }}
              >
                <option value="">Другой формат</option>
                <option value="A4">A4</option>
                <option value="A5">A5</option>
              </select>
            </label>
            <label>
              Корешок, мм
              <input
                type="number"
                min={0}
                max={100}
                value={d.testPrint.coverSpineMm}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  change((n) => {
                    n.testPrint!.coverSpineMm = value;
                  });
                }}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={d.testPrint.blankBacks}
                onChange={(e) => {
                  const checked = e.target.checked;
                  change((n) => {
                    n.testPrint!.blankBacks = checked;
                  });
                }}
              />
              Пустые обороты
            </label>
          </fieldset>
        )}
        <label>
          {ui('ui.c69cc8fffa25')}
          <input
            aria-label={ui('ui.c69cc8fffa25')}
            value={d.label}
            onChange={(e) =>
              change((n) => {
                n.label = e.target.value;
              })
            }
          />
        </label>
        <label>
          {ui('ui.bc2e06425be0')}
          <select
            aria-label={ui('ui.bc2e06425be0')}
            value={d.kind}
            onChange={(e) =>
              change((n) => {
                n.kind = e.target.value as ProductionProfile['kind'];
                if (n.kind !== 'print') delete n.testPrint;
                if (n.kind !== 'digital') delete n.digitalImage;
              })
            }
          >
            <option value="digital">{ui('ui.9cbfdd6a0e31')}</option>
            <option value="print">{ui('ui.91782928c4e3')}</option>
            <option value="media">{ui('ui.2f2bfeb36e93')}</option>
          </select>
        </label>
        <fieldset>
          <legend>{ui('ui.0f5c8283f4eb')}</legend>
          {(Object.keys(d.size) as (keyof ProductionProfile['size'])[]).map((key) => (
            <label key={key}>
              {labels[key]}
              <input
                aria-label={labels[key]}
                type="number"
                value={d.size[key] ?? ''}
                placeholder={ui('ui.011e1ca54824')}
                onChange={(e) =>
                  change((n) => {
                    n.size[key] = parse(e.target.value);
                  })
                }
              />
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>{ui('ui.243b35b6fe1c')}</legend>
          <label>
            {ui('ui.01763c5cbffa')}
            <select
              aria-label={ui('ui.01763c5cbffa')}
              value={d.pdfX ?? ''}
              onChange={(e) =>
                change((n) => {
                  n.pdfX = (e.target.value as ProductionProfile['pdfX']) || null;
                })
              }
            >
              <option value="">{ui('ui.011e1ca54824')}</option>
              <option value="PDF/X-1a:2001">{ui('ui.25d4e2a841aa')}</option>
              <option value="PDF/X-4:2010">{ui('ui.9ad39ec17f84')}</option>
            </select>
          </label>
          <label>
            {ui('ui.a37c9e6bf9a2')}
            <select
              value={d.colorSpace ?? ''}
              onChange={(e) =>
                change((n) => {
                  n.colorSpace = (e.target.value as ProductionProfile['colorSpace']) || null;
                })
              }
            >
              <option value="">{ui('ui.011e1ca54824')}</option>
              <option value="sRGB">{ui('ui.481174ff75e2')}</option>
              <option value="CMYK">{ui('ui.4b2342d6c7f8')}</option>
            </select>
          </label>
          {(['name', 'sha256'] as const).map((key) => (
            <label key={key}>
              {labels['icc.' + key]}
              <input
                value={d.icc[key] ?? ''}
                placeholder={ui('ui.011e1ca54824')}
                onChange={(e) =>
                  change((n) => {
                    n.icc[key] = e.target.value || null;
                  })
                }
              />
            </label>
          ))}
          <label>
            {ui('ui.a1d2aab55d73')}
            <input
              value={d.outputIntent ?? ''}
              placeholder={ui('ui.011e1ca54824')}
              onChange={(e) =>
                change((n) => {
                  n.outputIntent = e.target.value || null;
                })
              }
            />
          </label>
          {(['ppi', 'minLineMm', 'maxInkPercent'] as const).map((key) => (
            <label key={key}>
              {labels[key]}
              <input
                aria-label={labels[key]}
                type="number"
                value={d[key] ?? ''}
                placeholder={ui('ui.011e1ca54824')}
                onChange={(e) =>
                  change((n) => {
                    n[key] = parse(e.target.value);
                  })
                }
              />
            </label>
          ))}
          {(['fontsEmbedded', 'marks'] as const).map((key) => (
            <label key={key}>
              {key === 'fontsEmbedded' ? 'Встраивание шрифтов' : 'Метки реза'}
              <select
                value={d[key] === null ? 'unknown' : String(d[key])}
                onChange={(e) =>
                  change((n) => {
                    n[key] = e.target.value === 'unknown' ? null : e.target.value === 'true';
                  })
                }
              >
                <option value="unknown">{ui('ui.011e1ca54824')}</option>
                <option value="true">{ui('ui.93e6073f9005')}</option>
                <option value="false">{ui('ui.43e5ab70f691')}</option>
              </select>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>{ui('ui.61c659ca8f11')}</legend>
          {(['name', 'specificationVersion'] as const).map((key) => (
            <label key={key}>
              {labels['printer.' + key]}
              <input
                value={d.printer[key] ?? ''}
                placeholder={ui('ui.011e1ca54824')}
                onChange={(e) =>
                  change((n) => {
                    n.printer[key] = e.target.value || null;
                  })
                }
              />
            </label>
          ))}
          <label>
            {ui('ui.953dc142affe')}
            <select
              value={d.printer.evidenceAssetVersionId ?? ''}
              onChange={(e) =>
                change((n) => {
                  n.printer.evidenceAssetVersionId = e.target.value || null;
                })
              }
            >
              <option value="">{ui('ui.74e712e38ea9')}</option>
              {assets
                .filter((a) => a.state === 'clean')
                .map((a) => (
                  <option key={a.versionId} value={a.versionId}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
        </fieldset>
        <fieldset>
          <legend>{ui('ui.9222ef59b0d9')}</legend>
          <label>
            <input
              type="checkbox"
              checked={d.media.enabled}
              onChange={(e) =>
                change((n) => {
                  n.media.enabled = e.target.checked;
                })
              }
            />
            {ui('ui.45ef53fa6608')}
          </label>
          {(
            [
              'maxDurationSeconds',
              'widthPx',
              'heightPx',
              'fpsNum',
              'fpsDen',
              'audioSampleRate',
            ] as const
          ).map((key) => (
            <label key={key}>
              {labels[key]}
              <input
                type="number"
                value={d.media[key] ?? ''}
                placeholder={ui('ui.011e1ca54824')}
                onChange={(e) =>
                  change((n) => {
                    n.media[key] = parse(e.target.value);
                  })
                }
              />
            </label>
          ))}
          <label>
            {ui('ui.c5491938b3c8')}
            <select
              value={d.media.videoCodec ?? ''}
              onChange={(e) =>
                change((n) => {
                  n.media.videoCodec = e.target.value || null;
                })
              }
            >
              <option value="">{ui('ui.011e1ca54824')}</option>
              <option value="h264">{ui('ui.72a6c9135f1b')}</option>
            </select>
          </label>
        </fieldset>
        <p aria-label={ui('ui.48558185ab90')}>
          {checks.configurationReady
            ? 'Параметры заполнены; требуется проверка конечного файла'
            : 'Профиль неполон или содержит ошибки; выпуск заблокирован'}
        </p>
        <ul>
          {checks.issues.map((issue) => (
            <li key={issue}>
              {labels[issue] ??
                labels[issue.replace(/^size\.|^media\./, '')] ??
                'Проверьте параметр: ' + issue}
            </li>
          ))}
        </ul>
        <p>{ui('ui.e03d9b52c7f6')}</p>
        <button
          onClick={() =>
            void run(async () => {
              const saved = await textRequest(base, csrf, {
                document: d,
                expectedVersion: row?.version ?? 0,
                ...(row ? { profileId: row.profile_id } : {}),
              });
              await open(saved.id);
              await refresh();
              setMessage(ui('ui.e7ac2c8d2c86'));
            })
          }
        >
          {ui('ui.fd30c33585b9')}
        </button>
      </fieldset>
    </section>
  );
}
