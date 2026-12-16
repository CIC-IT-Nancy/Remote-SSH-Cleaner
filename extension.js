"use strict";
const vscode = require("vscode"),
	fs = require("fs/promises"),
	path = require("path"),
	os = require("os");
	
const {
	formatBytes
} = require("@draconides/format");

const {
	t
} = require("./i18n");

const out = vscode.window.createOutputChannel("Remote SSH Cleaner");
const config = vscode.workspace.getConfiguration("remoteSshCleaner");

async function exists(pth) {
	try {
		await fs.lstat(pth);
		return true;
	} catch (e) {
		if (e.code === "ENOENT") 
			return false;
		throw e;
	}
}

async function bytes(pth) {
	try {
		const link = await fs.lstat(pth);
		
		if (link.isSymbolicLink()) 
			return 0;
		
		if (!link.isDirectory()) 
			return link.size;
		
		let size = 0;
		for (const subPath of await fs.readdir(pth)) 
			size += await bytes(path.join(pth, subPath));
		
		return size;
	} catch {
		return 0;
	}
}

function human(bytes) {
	return formatBytes(bytes, {
		decimals: 1,
		conversion: "binary",
		style: "octet",
		unitFormat: "minimal",
		formatter: (value) =>
			new Intl.NumberFormat(
				vscode.env.language.toLowerCase().startsWith("fr") ? "fr-FR" : "en-US",
				{
					maximumFractionDigits: 1,
				}
			)
			.format(value),
	});
}

function inside(home, pth) {
	const r = path.relative(home, pth);
	
	return (
		r && r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r)
	);
}

const oneDay = 1000 * 60 * 60 * 24;
function getNumberOfDays(date1, date2) {
    return Math.round((date2.getTime() - date1.getTime()) / oneDay);
}

async function plan() {
	const home = os.homedir(),
		root = path.join(home, ".vscode-server");
		
	if (!(await exists(root))) 
		throw Error(t("targetMissing", root));
	
	const items = [];
	const add = async (pth, why) => {
		if (!inside(home, pth)) 
			throw Error(t("pathRejected", pth));
		
		if (await exists(pth)) 
			items.push({
				pth,
				why,
				size: await bytes(pth)
			});
	};
	
	if (config.get("cleanDownloadedVsix", true)){
		let cache = path.join(root, "data", "CachedExtensionVSIXs");
		if(await exists(cache))
			await add(cache, t("downloadedVsix"));

		cache = path.join(root, "extensionsCache");
		if(await exists(cache))
			await add(cache, t("downloadedVsix"));
	}
	
	if (config.get("cleanOldServers", true)) {
		const sr = path.join(root, "cli", "servers");
			//lru = path.join(sr, "lru.json");

		const infos = vscode.env.appRoot.split(/\\|\//);

		let keepVersions = [];
		/*if(await exists(lru)){
			let keepVersions = [infos[infos.length - 1]];
			try {
				for (const s of JSON.parse(await fs.readFile(lru, "utf8"))) {
					for (const h of s.match(/[0-9a-f]{40}/gi) || []) {
						keepVersions.push(h);
					}
				}
			} catch (e) {
				throw Error(t("lruUnreadable", e.message));
			}*/

			for (const s of infos) {
				const ver = s.split("-");
				if(ver[ver.length - 1].match(/[0-9a-f]{40}/gi)) {
					
					keepVersions.push(ver[ver.length - 1]);
				}
			}
			
			if (keepVersions.length){
				for (const n of await fs.readdir(root)){
					if (/^\.cli\..*\.log$/.test(n) && !keepVersions.some(el => n.includes(el))) 
						await add(path.join(root, n), t("cliLog"));
				}
			
			
				if(await exists(sr)){
					for (const n of await fs.readdir(sr)) {
						/*if (n === "lru.json" || n === ".locks") 
							continue;*/
						
						if (!keepVersions.some(el => n.includes(el)))
							await add(path.join(sr, n), t("oldServer"));
					}
				}
				
				const bin = path.join(root, "bin");
				if(await exists(bin)){
					for (const n of await fs.readdir(bin)) {
						/*if (n === "lru.json" || n === ".locks") 
							continue;*/
						if (!keepVersions.some(el => n.includes(el)))
							await add(path.join(bin, n), t("oldServer"));
					}
				}
				
				for (const n of await fs.readdir(root))
					if (/^code-.*$/.test(n) && !keepVersions.some(el => n.includes(el))) 
						await add(path.join(root, n), t("cliLog"));
			}
		/*} else 
		out.appendLine(t("lruMissing"));*/
	}
	
	if (config.get("cleanOldExtensions", true)) {
		const er = path.join(root, "extensions");
		if (await exists(er)) {
			const ds = await fs.readdir(er, {
				withFileTypes: true
			});
			
			for (const d of ds){
				if (d.name.endsWith(".vsctmp"))
					await add(path.join(er, d.name), t("temporaryInstall"));
			}
				
			const extF = path.join(er, "extensions.json");
			if ((await exists(extF))) {
				let keepExtensions = [];
				try {
					for (const ext of JSON.parse(await fs.readFile(extF, "utf8"))) {
						keepExtensions.push(ext.relativeLocation);
					}
				} catch (e) {
					throw Error(t("extensionsUnreadable", e.message));
				}

				for (const d of ds) {
					if (!d.isDirectory()) 
						continue;
					
					if(!keepExtensions.includes(d.name))
						await add(path.join(er, d.name), t("oldExtension", d.name));
					else if(d.name.startsWith("ms-python.vscode-pylance")){
						const pylance = path.join(er, d.name);
						for (const n of await fs.readdir(pylance))
							if (/^core.*$/.test(n)) 
								await add(path.join(root, n), t("oldExtension", 'coredump'));
					}
				}
			}
		} else 
			out.appendLine(t("extensionsMissing"));
	}

	if (config.get("cleanHistory", true)) {
		const hr = path.join(root, "data", "User", "History");
		if (await exists(hr)) {
			const wConfig = vscode.workspace.getConfiguration("workbench.localHistory");
			const maxSize = wConfig.maxFileSize * 1024 * wConfig.maxFileEntries;
			const maxDuration = config.get("cleanHistoryDuration", 0);

			const ds = await fs.readdir(hr, {
				withFileTypes: true
			});

			const toDay = Date.now();
			for (const d of ds) {
				if (!d.isDirectory()) 
					continue;

				const pth = path.join(hr, d.name);

				const size = await bytes(pth);
				
				if(size > maxSize){
					await add(pth, t("history", human(size)));
					continue;
				}

				const { mtime, ctime } = await fs.stat(pth)
				
				if(maxDuration <= 0)
					continue;
				
				const nbDays = getNumberOfDays(mtime, toDay);
				if(nbDays > maxDuration){
					await add(pth, t("oldExtension", nbDays+" days"));
				}
			}
		}
	}
	
	if (config.get("cleanUserCache", false))
		await add(path.join(home, ".cache"), t("userCache"));
	
	return {
		root,
		items
	};
}

async function run(remove) {
	if (!vscode.env.remoteName) {
		const a = await vscode.window.showWarningMessage(
			t("localWindowWarning"), {
				modal: true
			},
			t("continueLocally"),
		);
		if (a !== t("continueLocally")) 
			return;
	}
	
	out.clear();
	out.show(true);
	
	let toDelete;
	try {
		toDelete = await plan();
	} catch (e) {
		return vscode.window.showErrorMessage(t("cleanupError", e.message));
	}
	
	const total = toDelete.items.reduce((sum, file) => sum + file.size, 0);
	
	out.appendLine(t("target", toDelete.root));
	toDelete.items.forEach((file) => out.appendLine(`- ${human(file.size)} | ${file.why} | ${file.pth}`));
	out.appendLine(t("total", human(total)));
	
	if (!toDelete.items.length)
		return vscode.window.showInformationMessage(t("nothingToClean"));
	
	if (!remove)
		return vscode.window.showInformationMessage(
			t("previewDone", toDelete.items.length, human(total)),
		);
		
	const action = await vscode.window.showWarningMessage(
		t("confirmDelete", toDelete.items.length, human(total)), {
			modal: true
		},
		t("delete"),
	);
	
	if (action !== t("delete")) 
		return;

	let ok = 0,
		bad = 0;
	for (const file of toDelete.items){
		try {
			await fs.rm(file.pth, {
				recursive: true,
				force: true
			});
			ok += file.size;
		} catch (e) {
			bad++;
			out.appendLine(t("deleteError", i.p, e.message));
		}
	}

	vscode.window.showInformationMessage(
		t("cleanupDone", human(ok), bad ? t("failures", bad) : ""),
	);
}

async function checkOnStartup() {
	if (!config.get("checkOnStartup", true)) 
		return;

	// dont analyse local machine
	if (!vscode.env.remoteName) 
		return;

	let toDelete;
	try {
		toDelete = await plan();
	} catch (e) {
		out.appendLine(t("startupCheckError", e.message));
		return;
	}
	if (!toDelete.items.length) return;
	const total = toDelete.items.reduce((sum, file) => sum + file.size, 0);
	const action = await vscode.window.showInformationMessage(
		t("startupAvailable", toDelete.items.length, human(total)),
		t("cleanNow"),
		t("showDetails"),
		t("ignore"),
	);

	if (action === t("cleanNow")) 
		await run(true);
	else if (action === t("showDetails")) 
		await run(false);
}

function activate(ctx) {
	ctx.subscriptions.push(
		out,
		vscode.commands.registerCommand("remoteSshCleaner.preview", () =>
			run(false),
		),
		vscode.commands.registerCommand("remoteSshCleaner.clean", () => run(true)),
	);

	const delay = Math.max(0, Math.min(300, Number(config.get("startupDelaySeconds", 5)) || 0)) * 1000;
	const timer = setTimeout(() => checkOnStartup(), delay);
	
	ctx.subscriptions.push({
		dispose: () => clearTimeout(timer)
	});
}


module.exports = {
	activate,
	deactivate() {}
};
