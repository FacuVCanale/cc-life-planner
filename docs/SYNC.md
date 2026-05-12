# Sync entre dispositivos (opcional)

Tu data personal (`state/`, `plans/`, `log/`, `reviews/`) vive fuera del repo público — todo `.gitignored`. Si querés sincronizarla entre PCs **y** además aprovecharla como base de conocimiento navegable, podés mover esas carpetas a un **Obsidian vault** y sincronizar el vault con un **repo privado** vía el plugin Obsidian Git.

Setup total: ~10 minutos, una vez. Todo gratis.

## Arquitectura

```
<ObsidianVault>/
└── life-planner/           ← acá vive tu data personal
    ├── state/
    ├── plans/
    ├── log/
    └── reviews/

<este repo>/
├── state/   ← junction/symlink a ObsidianVault/life-planner/state
├── plans/   ← junction/symlink a ObsidianVault/life-planner/plans
├── log/     ← junction/symlink a ObsidianVault/life-planner/log
└── reviews/ ← junction/symlink a ObsidianVault/life-planner/reviews
```

Las slash commands siguen escribiendo a `state/`, `plans/`, etc. — el OS resuelve los links transparentemente. El viewer también. Cero cambios en el código.

## Setup (primer dispositivo)

### 1. Crear vault (si no tenés uno)

Cualquier carpeta sirve. Ejemplo: `~/Documents/ObsidianVault/` (Mac/Linux) o `C:\Users\<vos>\Documents\ObsidianVault\` (Windows).

### 2. Mover la data y crear los links

**Windows (PowerShell):**

```powershell
.\scripts\sync-setup.ps1
# o directo:
.\scripts\sync-setup.ps1 -VaultPath C:\Users\<vos>\Documents\ObsidianVault
```

**Mac / Linux:**

```bash
chmod +x scripts/sync-setup.sh
./scripts/sync-setup.sh ~/Documents/ObsidianVault
```

El script:
- Crea `<vault>/life-planner/` con las 4 subcarpetas.
- Mueve tu data existente desde el repo al vault.
- Reemplaza las carpetas del repo por junctions (Windows) o symlinks (Mac/Linux).
- Es idempotente: si lo corrés de nuevo, no rompe nada.

### 3. Crear un repo privado para el vault

En GitHub, creá un repo **privado** vacío. Ej: `tu-usuario/my-life-vault`.

### 4. Conectar Obsidian al vault

1. Abrí Obsidian → "Open folder as vault" → elegí la carpeta del vault.
2. Settings → Community plugins → desactivá Restricted mode.
3. Browse → buscá **"Obsidian Git"** → Install → Enable.
4. Settings del plugin → configurá:
   - **Auto pull** al abrir: ON, cada 10 min.
   - **Auto backup** (commit + push): ON, cada 10 min.
   - **Commit message**: `vault: {{date}}` o lo que prefieras.

### 5. Inicializar git en el vault y conectar al remote

Desde una terminal en la raíz del vault (no del repo):

```bash
cd <path-al-vault>
git init
git remote add origin git@github.com:tu-usuario/my-life-vault.git
git add .
git commit -m "initial vault"
git branch -M main
git push -u origin main
```

(O usá HTTPS si no tenés SSH configurado.)

Listo. Obsidian va a auto-pull + auto-push cada 10 minutos.

## Setup (segundo dispositivo)

1. Cloná **este** repo (cc-life-planner) como siempre.
2. Cloná tu **vault privado** donde quieras: `git clone git@github.com:tu-usuario/my-life-vault.git ~/Documents/ObsidianVault`.
3. Corré el script de sync apuntando al vault recién clonado:
   ```powershell
   .\scripts\sync-setup.ps1 -VaultPath C:\Users\<vos>\Documents\ObsidianVault
   ```
   o
   ```bash
   ./scripts/sync-setup.sh ~/Documents/ObsidianVault
   ```
   En este paso, como el repo está recién clonado, no hay data que mover; el script sólo crea los links.
4. Abrí Obsidian, abrí el vault, activá Obsidian Git, listo.

## ¿Y para los demás que usan tu fork?

Es **opcional**. El comportamiento default del repo (sin correr el script) sigue funcionando: data vive en las carpetas locales, sin sync. El que quiera sync entre PCs corre el script una vez.

## Troubleshooting

- **Windows: "el junction no se crea"** → asegurate de estar en PowerShell (no cmd) y que el path del vault no tenga caracteres raros. Los junctions no requieren admin.
- **Mac: "Permission denied"** → `chmod +x scripts/sync-setup.sh`.
- **Conflicto de merge en el vault** → abrí el vault en una IDE/Obsidian, resolvé manualmente, commiteá. Igual que cualquier repo git.
- **Quiero revertir** → borrá las junctions/symlinks del repo, copiá los archivos desde `<vault>/life-planner/<folder>/` de vuelta a las carpetas originales.

## Privacidad

El vault es un repo **privado** aparte. Este repo (público) nunca ve tu data — las carpetas `state/`, `plans/`, `log/`, `reviews/` siguen en `.gitignore`, y como son junctions/symlinks, git ni siquiera intenta indexarlas.
