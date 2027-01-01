// =====================================================================
// Gerenciador Inteligente de Releases no GitHub Actions
// - Se mudou de versão: apaga releases/tags antigos e cria nova release
//   com todas as mudanças descritas e novos artefatos.
// - Se manteve a versão (novo commit): preserva a release atual,
//   adiciona apenas os novos commits na descrição, atualiza a tag e
//   substitui os arquivos anexados pelos recém-compilados.
// =====================================================================
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const COMMIT_MARKER_RE = /<!--\s*PROJECAO_ICM_COMMIT:([0-9a-f]{7,40})\s*-->/i;
const FOOTER_BLOCK_RE = /\n?<!--\s*PROJECAO_ICM_FOOTER_START\s*-->[\s\S]*?<!--\s*PROJECAO_ICM_FOOTER_END\s*-->\s*$/i;

function execGit(args, cwd) {
    return execFileSync('git', args, {
        cwd: cwd || process.cwd(),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
}

function commitExists(sha, cwd) {
    if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha)) return false;
    try {
        execGit(['cat-file', '-e', sha + '^{commit}'], cwd);
        return true;
    } catch (e) {
        return false;
    }
}

function getCommitsInRange(fromSha, toSha, maxCount, cwd) {
    const args = ['log'];
    if (fromSha && commitExists(fromSha, cwd)) {
        args.push(`${fromSha}..${toSha || 'HEAD'}`);
    } else {
        args.push(toSha || 'HEAD');
    }
    args.push(`--max-count=${maxCount || 50}`, '--no-merges', '--format=%H%x1f%h%x1f%an%x1f%ad%x1f%s%x1f%b%x1e', '--date=short');
    let raw = '';
    try {
        raw = execGit(args, cwd);
    } catch (e) {
        return [];
    }
    if (!raw) return [];
    return raw.split('\x1e').map((rec) => rec.trim()).filter(Boolean).map((rec) => {
        const parts = rec.split('\x1f');
        return {
            sha: (parts[0] || '').trim(),
            shortSha: (parts[1] || '').trim(),
            author: (parts[2] || '').trim(),
            date: (parts[3] || '').trim(),
            subject: (parts[4] || '').trim(),
            body: (parts[5] || '').trim()
        };
    }).filter((c) => c.sha && c.subject);
}

function formatCommitBullets(commits, repoSlug) {
    if (!commits || commits.length === 0) {
        return '- Recompilação dos artefatos sem novos commits de código.\n';
    }
    return commits.map((c) => {
        const link = repoSlug ? `[\`${c.shortSha}\`](https://github.com/${repoSlug}/commit/${c.sha})` : `\`${c.shortSha}\``;
        let line = `- **${c.subject}** (${link} — ${c.author}, ${c.date})`;
        if (c.body) {
            const cleanedBody = c.body
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter(Boolean)
                .map((l) => `  > ${l}`)
                .join('\n');
            if (cleanedBody) line += '\n' + cleanedBody;
        }
        return line;
    }).join('\n') + '\n';
}

function buildFooterBlock({ tag, headSha, shortHead, checksumsText, repoSlug }) {
    const compareOrCommit = repoSlug
        ? `[\`${shortHead}\`](https://github.com/${repoSlug}/commit/${headSha})`
        : `\`${shortHead}\``;
    const shaBlock = checksumsText && checksumsText.trim()
        ? `\`\`\`text\n${checksumsText.trim()}\n\`\`\``
        : '_Checksums indisponíveis._';

    return [
        '',
        '<!-- PROJECAO_ICM_FOOTER_START -->',
        '---',
        `### 📦 Arquivos & Verificação (${tag} • Build ${compareOrCommit})`,
        '',
        '**Checksums SHA-256 dos artefatos atuais:**',
        shaBlock,
        `<!-- PROJECAO_ICM_COMMIT:${headSha} -->`,
        '<!-- PROJECAO_ICM_FOOTER_END -->'
    ].join('\n');
}

function extractRecordedCommit(releaseBody) {
    if (!releaseBody) return '';
    const m = String(releaseBody).match(COMMIT_MARKER_RE);
    return m ? m[1] : '';
}

function buildNewReleaseBody({ tag, commits, headSha, shortHead, checksumsText, repoSlug, prevTag }) {
    const header = [
        `## 🚀 Projeção ICM ${tag}`,
        '',
        prevTag
            ? `### 📋 Mudanças incluídas desde \`${prevTag}\``
            : '### 📋 Mudanças incluídas nesta versão',
        '',
        formatCommitBullets(commits, repoSlug)
    ].join('\n');

    return header + buildFooterBlock({ tag, headSha, shortHead, checksumsText, repoSlug });
}

function buildIncrementalReleaseBody({ existingBody, tag, newCommits, prevSha, headSha, shortHead, checksumsText, repoSlug }) {
    const baseWithoutFooter = String(existingBody || '')
        .replace(FOOTER_BLOCK_RE, '')
        .replace(COMMIT_MARKER_RE, '')
        .trimEnd();

    const shortPrev = prevSha ? prevSha.slice(0, 7) : 'anterior';
    const today = new Date().toISOString().slice(0, 10);
    const compareLink = (repoSlug && prevSha && headSha && prevSha !== headSha)
        ? ` ([diff](https://github.com/${repoSlug}/compare/${prevSha}...${headSha}))`
        : '';

    const incrementHeader = `### 🔄 Novas alterações (${shortPrev} → ${shortHead} • ${today})${compareLink}`;
    const incrementSection = [
        '',
        incrementHeader,
        '',
        formatCommitBullets(newCommits, repoSlug)
    ].join('\n');

    const headerFallback = baseWithoutFooter || `## 🚀 Projeção ICM ${tag}`;
    const footer = buildFooterBlock({ tag, headSha, shortHead, checksumsText, repoSlug });
    return headerFallback + '\n' + incrementSection + footer;
}

async function ghApi(token, method, apiUrl, jsonBody, rawBody, contentType) {
    const headers = {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'ProjecaoICM-ReleaseBot/3.0'
    };
    const init = { method, headers };
    if (jsonBody !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(jsonBody);
    } else if (rawBody !== undefined) {
        headers['Content-Type'] = contentType || 'application/octet-stream';
        headers['Content-Length'] = String(rawBody.length);
        init.body = rawBody;
    }

    const res = await fetch(apiUrl, init);
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!res.ok) {
        const msg = (data && data.message) ? data.message : text;
        throw new Error(`GitHub API ${method} ${apiUrl} falhou (${res.status}): ${msg}`);
    }
    return data;
}

async function resolveTagCommitSha(token, repoSlug, tagName) {
    try {
        const refData = await ghApi(token, 'GET', `https://api.github.com/repos/${repoSlug}/git/ref/tags/${encodeURIComponent(tagName)}`);
        if (!refData || !refData.object) return '';
        if (refData.object.type === 'tag') {
            const tagObj = await ghApi(token, 'GET', refData.object.url);
            return (tagObj && tagObj.object && tagObj.object.sha) ? tagObj.object.sha : '';
        }
        return refData.object.sha || '';
    } catch (e) {
        return '';
    }
}

async function upsertGitTag(token, repoSlug, tagName, commitSha) {
    const fullRef = `refs/tags/${tagName}`;
    try {
        await ghApi(token, 'PATCH', `https://api.github.com/repos/${repoSlug}/git/${fullRef}`, {
            sha: commitSha,
            force: true
        });
        console.log(`Tag ${tagName} atualizada para commit ${commitSha.slice(0, 7)}.`);
    } catch (e) {
        await ghApi(token, 'POST', `https://api.github.com/repos/${repoSlug}/git/refs`, {
            ref: fullRef,
            sha: commitSha
        });
        console.log(`Tag ${tagName} criada em ${commitSha.slice(0, 7)}.`);
    }
}

async function deleteReleaseAndTag(token, repoSlug, rel) {
    console.log(`Removendo release antiga: ${rel.tag_name} (id=${rel.id})...`);
    await ghApi(token, 'DELETE', `https://api.github.com/repos/${repoSlug}/releases/${rel.id}`);
    try {
        await ghApi(token, 'DELETE', `https://api.github.com/repos/${repoSlug}/git/refs/tags/${encodeURIComponent(rel.tag_name)}`);
        console.log(`Tag antiga removida: ${rel.tag_name}`);
    } catch (e) {
        console.log(`Aviso ao remover tag ${rel.tag_name}: ${e.message}`);
    }
}

async function replaceReleaseAssets(token, release, assetPaths) {
    const uploadBase = String(release.upload_url || '').replace(/\{.*$/, '');
    const existingAssets = Array.isArray(release.assets) ? release.assets : [];

    for (const filePath of assetPaths) {
        if (!fs.existsSync(filePath)) {
            throw new Error(`Artefato obrigatório não encontrado para upload: ${filePath}`);
        }
        const fileName = path.basename(filePath);
        const dup = existingAssets.find((a) => a && a.name === fileName);
        if (dup) {
            console.log(`Substituindo arquivo existente na release: ${fileName} (asset id=${dup.id})...`);
            await ghApi(token, 'DELETE', dup.url);
        }
        const buf = fs.readFileSync(filePath);
        const upUrl = `${uploadBase}?name=${encodeURIComponent(fileName)}`;
        console.log(`Enviando ${fileName} (${(buf.length / (1024 * 1024)).toFixed(2)} MB)...`);
        await ghApi(token, 'POST', upUrl, undefined, buf, 'application/octet-stream');
    }
}

async function runMain() {
    const token = process.env.GITHUB_TOKEN || '';
    const repoSlug = process.env.GITHUB_REPOSITORY || '';
    const tag = process.env.RELEASE_TAG || '';
    const cwd = process.cwd();

    if (!token || !repoSlug || !tag) {
        throw new Error('Variáveis GITHUB_TOKEN, GITHUB_REPOSITORY e RELEASE_TAG são obrigatórias.');
    }

    const headSha = execGit(['rev-parse', 'HEAD'], cwd);
    const shortHead = headSha.slice(0, 7);
    const checksumsPath = path.join(cwd, 'SHA256SUMS.txt');
    const zipPath = path.join(cwd, 'ProjecaoICM-Windows.zip');
    const checksumsText = fs.existsSync(checksumsPath) ? fs.readFileSync(checksumsPath, 'utf8') : '';

    // 1. Lista todas as releases existentes (incluindo drafts se houver)
    const releases = await ghApi(token, 'GET', `https://api.github.com/repos/${repoSlug}/releases?per_page=100`);
    const currentRelease = releases.find((r) => r && r.tag_name === tag);
    const oldReleases = releases.filter((r) => r && r.tag_name !== tag);

    // Captura referência da release antiga mais recente antes de removê-la (para listar tudo que mudou na nova versão)
    let prevVersionTag = '';
    let prevVersionSha = '';
    if (!currentRelease && oldReleases.length > 0) {
        const latestOld = oldReleases[0];
        prevVersionTag = latestOld.tag_name || '';
        prevVersionSha = extractRecordedCommit(latestOld.body);
        if (!prevVersionSha) {
            prevVersionSha = await resolveTagCommitSha(token, repoSlug, prevVersionTag);
        }
    }

    // 2. Apaga todas as releases de versões anteriores (diferentes da tag atual)
    for (const oldRel of oldReleases) {
        await deleteReleaseAndTag(token, repoSlug, oldRel);
    }

    // 3. Garante que a tag aponta para o commit atual
    await upsertGitTag(token, repoSlug, tag, headSha);

    if (currentRelease) {
        // MESMA VERSÃO + NOVO COMMIT: mantém release, atualiza arquivos e anexa só o que mudou a mais
        let prevSha = extractRecordedCommit(currentRelease.body);
        if (!prevSha && /^[0-9a-f]{7,40}$/i.test(String(currentRelease.target_commitish || ''))) {
            prevSha = currentRelease.target_commitish;
        }
        if (!prevSha) {
            prevSha = await resolveTagCommitSha(token, repoSlug, tag);
        }

        let newCommits = [];
        if (prevSha && prevSha.toLowerCase() !== headSha.toLowerCase() && commitExists(prevSha, cwd)) {
            newCommits = getCommitsInRange(prevSha, headSha, 40, cwd);
        }
        if (newCommits.length === 0 && (!prevSha || prevSha.toLowerCase() !== headSha.toLowerCase())) {
            newCommits = getCommitsInRange(null, headSha, 1, cwd);
        }

        const updatedBody = buildIncrementalReleaseBody({
            existingBody: currentRelease.body || '',
            tag,
            newCommits,
            prevSha,
            headSha,
            shortHead,
            checksumsText,
            repoSlug
        });

        console.log(`Atualizando release existente ${tag} com ${newCommits.length} novo(s) commit(s)...`);
        await replaceReleaseAssets(token, currentRelease, [zipPath, checksumsPath]);
        const patched = await ghApi(token, 'PATCH', `https://api.github.com/repos/${repoSlug}/releases/${currentRelease.id}`, {
            tag_name: tag,
            target_commitish: headSha,
            name: `Projeção ICM ${tag}`,
            body: updatedBody,
            draft: false,
            prerelease: false
        });
        console.log('Release atualizada com sucesso:', patched.html_url);
    } else {
        // NOVA VERSÃO: cria release limpa com todas as mudanças descritas
        const commits = getCommitsInRange(prevVersionSha, headSha, 60, cwd);
        const body = buildNewReleaseBody({
            tag,
            commits,
            headSha,
            shortHead,
            checksumsText,
            repoSlug,
            prevTag: prevVersionTag
        });

        console.log(`Criando nova release ${tag} com ${commits.length} commit(s) descritos...`);
        const created = await ghApi(token, 'POST', `https://api.github.com/repos/${repoSlug}/releases`, {
            tag_name: tag,
            target_commitish: headSha,
            name: `Projeção ICM ${tag}`,
            body,
            draft: false,
            prerelease: false
        });
        await replaceReleaseAssets(token, created, [zipPath, checksumsPath]);
        console.log('Nova release publicada com sucesso:', created.html_url);
    }
}

module.exports = {
    COMMIT_MARKER_RE,
    FOOTER_BLOCK_RE,
    extractRecordedCommit,
    formatCommitBullets,
    buildNewReleaseBody,
    buildIncrementalReleaseBody,
    getCommitsInRange
};

if (require.main === module) {
    runMain().catch((err) => {
        console.error('Erro ao gerenciar GitHub Release:', err);
        process.exit(1);
    });
}
