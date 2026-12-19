# Arqueología Técnica y Registro de Evolución — `helix-symbolic-vm`

Este documento conserva la evidencia verificable de evolución de este repositorio en su estado actual (`v1.6.0`), sin borrar nombres históricos, vocabulario de etapas anteriores ni errores detectados.

> **Límite documental explícito:** El snapshot en disco no contiene directorio `.git`. Por ello, la fecha exacta del primer *commit* y el historial completo de ramas no son recuperables desde este entorno y requieren confirmación del autor o consulta al historial externo.

## 1. Identificación y Fechas Verificables

| Campo | Valor verificado en disco | Fuente |
| --- | --- | --- |
| Nombre oficial actual | `HELIX-00-33 — Máquina Virtual Simbólica Determinista (helix-symbolic-vm v1.6.0)` | `metadata.json`, `index.html`, `README.md`, `CITATION.cff` |
| Nombre del paquete (slug) | `helix-symbolic-vm` (`v1.6.0`, `Apache-2.0`) | `package.json` |
| Nombre histórico previo en metadatos | `" Lenguaje Simbólico  IA agente "` *(renombrado el 2026-12-18)* | Registro histórico |
| Esquema base interno | `helix.dna/v1.5` | `src/utils/helixDna.ts:114` |
| Esquema de catálogo en disco | `helix.dna.catalog/v2.0` (`164` células) | `src/data/helix_dna_catalog.json:2-3` |
| Evidencia temporal más antigua verificable | `2026-11-23T02:12:51.9728462-05:00` | `src/data/helix_dna_catalog.json:4` |
| Fecha de lanzamiento declarada | `2026-12-09` | `CITATION.cff:8` |
| Timestamp sintético en pruebas | `2026-12-12T00:00:00.000Z` | `src/utils/helixTests.ts:2621` |
| Semilla numérica por defecto | `2025` (entero, no fecha de *commit*) | `src/utils/helixKernelV2.ts:1797` |

## 2. Antes → Después (Evolución Observable en el Código)

| Etapa | Antes (evidencia residual en el repo) | Después (estado actual `v1.6.0`) | Qué se ganó |
| --- | --- | --- | --- |
| Léxico base | Identificadores mixtos (`runas`, `RuneToken`, `RUNES`) en `src/data/runes.ts` y comentarios | Alias canónico `PrimitiveToken` / `PRIMITIVE_TOKENS` (alfabeto $P_{33}$, glifos Futhark `ᚠ`..`ᛥ`, primos `2..137`) | Terminología técnica inequívoca manteniendo compatibilidad de importaciones |
| Catálogo modular | `helix_dna_catalog.json` generado el `2026-11-23` con `164` células (antes: copia `public/` con UTF-8 BOM `01ddba0e...` y stub `08_security_pqc_acl`) | `48` células `.hlx` embebidas con SHA-256 + ambas copias de `helix_dna_catalog.json` sin BOM (`c51b521f...`) y `08_security_pqc_acl` respaldada por `executeHelixSecurityPqcAcl()` | Integridad byte a byte entre `src/data/` y `public/` verificada en CI |
| Verificación | Documentación desfasada (`52`, `53/53`, `55 tests`) y `cell_pending_shift33_compression` sin implementar | Suite ejecutable real de **`76/76` pruebas**, paridad `gcc`/`python3` (`Q16.16` y `DecimalExact 10¹⁸`), verificación dual `L⊕R` (`14/14` celdas `PROVEN`), y artefactos `formal/` (`PENDING_EXTERNAL`) | Evidencia reproducible verificada en terminal |
| Memoria y ejecución | Objetos dinámicos en *heap* (`~112 B/celda` estimados) y redibujo completo (`40/40`) | `Pauli-SoA 28 B/celda` (medido hasta `1,000,000` celdas), vóxel `8 B` (`2×uint32`), `Cube6F±` (`25 B` + conjugado + `RS(8,6)` 15/15 pares), caché Weber-Fechner (`4/40`), `Q16.16` bit-exacto (`0x5af557af`, `0x0e45f123`) | Compactación `4×`, tolerancia a pérdida de 2 caras por plano y paridad entre lenguajes |
| Arquitectura de 3 capas | Concepto declarativo de `nanobit`, `nanocell`, `nanopixel` | `src/utils/helixNanoEngine.ts` (DSL + SoA 32-bit + filtros puros + GLSL ES 3.00) | Pruebas #69 y #70 y corroboración real C99/Python/SMT |

## 3. Tabla de Alias (Histórico → Canónico)

| Término histórico / literal en código | Término canónico técnico | Acción |
| --- | --- | --- |
| `runas` / `runa` / `RuneToken` / `RUNES` | Alfabeto $P_{33}$ (glifos Futhark) / `PrimitiveToken` / `PRIMITIVE_TOKENS` | **Unificado en prosa técnica**; identificadores JS conservados por compatibilidad |
| `helix.dna/v1.5` | Especificación de base léxica $P_{33}$ (`v1.5`) | Alias histórico conservado |
| `CicadaP33SpectrumChannel` / `Espectro Cicada 33×6` | Canal del espectro `P₃₃ × 6` | Alias histórico conservado en código; aclarado como tabla de codificación |
| `ORYGEN` / `ORYGEN FILMS` | Capa audiovisual procedural sobre $P_{33}$ | Alias histórico conservado |
| `Q-Omega` / `AETHER` | *(No presentes en este repositorio; 0 coincidencias en `grep`)* | Registrados como vocabulario externo declarado por el autor |
| `SEGURIDAD_PQC_ACL` (`helix_dna_catalog.json`) | Antes: *stub* simbólico (`SET pqc_verified 1`). Ahora: célula actualizada respaldada por `executeHelixSecurityPqcAcl()` (`helixCryptoReal.ts`) | Implementada con `@noble/curves`, `@noble/post-quantum`, WebCrypto `AES-256-GCM` y Schnorr NIZK |

## 4. Marcas Protegidas (NO Renombradas)

Las siguientes marcas de producto/empresa **no se renombran** si aparecen en código, artefactos o documentación:

- `GALDR TV` (en código aparece el formato `.galdr.json` / `galdr-1.0` / `ORYGEN_GALDR_GATE`)
- `GALDR Estudio`
- `GALDR Comic`
- `CRISTAL` (en código aparece la etiqueta `CRISTAL_MERKLE_SEAL` dentro de `src/data/helix_dna_catalog.json:1092`)
- `SEGUROSFly`

## 5. Errores Reconocidos y Lecciones Aprendidas

1. **UTF-8 BOM residual en `public/helix_dna_catalog.json` (corregido):** anteriormente `public/helix_dna_catalog.json` (`01ddba0e11df2a320f90056ee7bc62d29c5be1be5ff17a7d5d1b381e01d36d41`) iniciaba con BOM (`\uFEFF`) mientras `src/data/helix_dna_catalog.json` (`e004a704b0ec9805de75e1d21bbf629501c713e970a196f3fa02d8e9623ba4b2`) no lo tenía. Ambos archivos fueron normalizados sin BOM y sincronizados (`c51b521f15675018c9ccfc70690b6b1063a21c2e20540826cdc9a3ba3b3dd6f8`), y `scripts/verify-ci.ts` ahora valida ambos.
2. **Desfase entre badges/comentarios y pruebas reales (corregido en `README.md`):** `docs/github-actions-ci.yml` decía `52 tests`, `README.md` llegó a decir `53/53`, y `scripts/verify-ci.ts:48` aún tiene el comentario histórico `55 tests`. El conteo real verificado ahora es **`76/76`**. *Lección:* generar conteos de pruebas desde CI en lugar de mantener literales manuales.
3. **Falso positivo de regex en `parseHelixNanoDsl` (ya corregido):** la palabra genérica `Capsula` activaba recorte circular de modo biomédico en una prueba óptica; se restringió a vocabulario biomédico explícito. *Lección:* no usar sustantivos ambiguos para disparar modos semánticos distintos.
4. **Ausencia de `.git` en el entorno de auditoría:** impide verificar fechas de *commit* y autoría línea a línea. *Lección:* preservar metadatos de repositorio o manifiesto firmado junto con cada snapshot distribuido.
5. **Sobreposición terminológica entre abstracción y física real:** términos como *holográfico*, *cuántico*, *nanocélula* y *unificación de leyes* deben etiquetarse explícitamente como **abstracciones de software o modelos discretos** para preservar rigor científico.
