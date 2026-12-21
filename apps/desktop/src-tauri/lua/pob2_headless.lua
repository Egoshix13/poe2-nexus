-- PoE2 Nexus — Minimal Read-Only Headless Host & Warm Daemon for Installed Path of Building 2
-- Stubs SimpleGraphic UI callbacks, blocks updater/network/process spawning/FFI/bytecode,
-- confines filesystem access strictly to PoB2 install (read-only) and throwaway temp user dir,
-- supports both classic one-shot file mode (NEXUS_REQ_PATH/NEXUS_RESP_PATH) and persistent warm
-- stdin/stdout NDJSON daemon mode (NEXUS_DAEMON_MODE == "1") with in-VM build caching.

local raw_io_open = io.open
local raw_stdin = io.stdin
local raw_stdout = io.stdout
local raw_loadstring = loadstring
local raw_load = load

local DAEMON_FRAME_PREFIX = "__NX_POB2_FRAME__"

local function normalizePath(p)
	if type(p) ~= "string" then return "" end
	return (p:gsub("\\", "/"))
end

local function isSafeInstallPath(p)
	return type(p) == "string" and p ~= "" and not p:find(";", 1, true) and not p:find("[%c]")
end

local function isSafeRelativeModule(fileName)
	if type(fileName) ~= "string" or fileName == "" then return false end
	if fileName:find("[%c]") or fileName:find("..", 1, true) then return false end
	if fileName:match("^[/\\]") or fileName:match("^%a:") then return false end
	return true
end

local function loadLuaTextFile(path)
	local f = raw_io_open(path, "rb")
	if not f then return nil, "cannot open file" end
	local data = f:read("*a")
	f:close()
	if not data then return nil, "cannot read file" end
	-- Block precompiled Lua / LuaJIT bytecode (\27Lua / \27LJ)
	if data:sub(1, 1) == "\27" then
		return nil, "bytecode loading disabled"
	end
	return raw_loadstring(data, "@" .. path)
end

local function isPathInside(target, base)
	if type(base) ~= "string" or base == "" then return false end
	local nt = normalizePath(target):lower()
	local nb = normalizePath(base):lower():gsub("/+$", "")
	return nt == nb or nt:sub(1, #nb + 1) == nb .. "/"
end

local function readAll(path)
	local f = raw_io_open(path, "rb")
	if not f then return nil end
	local data = f:read("*a")
	f:close()
	return data
end

local function writeAll(path, data)
	local f, err = raw_io_open(path, "wb")
	if not f then error("Failed writing response: " .. tostring(err)) end
	f:write(data)
	f:close()
end

-- SimpleGraphic API stubs
local callbackTable = { }
local mainObject
function runCallback(name, ...)
	if callbackTable[name] then return callbackTable[name](...)
	elseif mainObject and mainObject[name] then return mainObject[name](mainObject, ...) end
end
function SetCallback(name, func) callbackTable[name] = func end
function GetCallback(name) return callbackTable[name] end
function SetMainObject(obj) mainObject = obj end

local imageHandleClass = { }
imageHandleClass.__index = imageHandleClass
function NewImageHandle() return setmetatable({ }, imageHandleClass) end
function imageHandleClass:Load() self.valid = true end
function imageHandleClass:Unload() self.valid = false end
function imageHandleClass:IsValid() return self.valid end
function imageHandleClass:SetLoadingPriority() end
function imageHandleClass:ImageSize() return 1, 1 end

function RenderInit() end
function GetScreenSize() return 1920, 1080 end
function GetScreenScale() return 1 end
function GetDPIScaleOverridePercent() return 0 end
function SetDPIScaleOverridePercent() end
function SetClearColor() end
function SetDrawLayer() end
function SetViewport() end
function SetDrawColor() end
function DrawImage() end
function DrawImageQuad() end
function DrawString() end
function DrawStringWidth() return 1 end
function DrawStringCursorIndex() return 0 end
function StripEscapes(text) return text:gsub("%^%d", ""):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^x%x%x%x%x%x", "") end
function GetAsyncCount() return 0 end
function NewFileSearch() end
function SetWindowTitle() end
function GetCursorPos() return 0, 0 end
function SetCursorPos() end
function ShowCursor() end
function IsKeyDown() return false end
function Copy() end
function Paste() return "" end
function Deflate() return "" end
function Inflate() return "" end
function GetTime() return math.floor(os.clock() * 1000) end
function GetScriptPath() return NEXUS_INSTALL_PATH or "" end
function GetRuntimePath() return NEXUS_INSTALL_PATH or "" end
function GetUserPath() return NEXUS_USER_PATH or "" end
function MakeDir() end
function RemoveDir() end
function SetWorkDir() end
function GetWorkDir() return "" end
function LaunchSubScript() end
function AbortSubScript() end
function IsSubScriptRunning() return false end
function GetSubScript() end
function LoadModule(fileName, ...)
	if not isSafeRelativeModule(fileName) then
		error("LoadModule() rejected unsafe path: " .. tostring(fileName))
	end
	if not fileName:match("%.lua$") then fileName = fileName .. ".lua" end
	local func, err = loadLuaTextFile(fileName)
	if func then return func(...) end
	error("LoadModule() error loading '" .. fileName .. "': " .. tostring(err))
end
function PCall(func, ...)
	local ret = { pcall(func, ...) }
	if ret[1] then table.remove(ret, 1) return nil, unpack(ret) end
	return ret[2]
end
function PLoadModule(fileName, ...)
	if not isSafeRelativeModule(fileName) then
		error("PLoadModule() rejected unsafe path: " .. tostring(fileName))
	end
	if not fileName:match("%.lua$") then fileName = fileName .. ".lua" end
	local func, err = loadLuaTextFile(fileName)
	if func then return PCall(func, ...) end
	error("PLoadModule() error loading '" .. fileName .. "': " .. tostring(err))
end
local conLogs = { }
function ConPrintf(fmt, ...)
	if #conLogs < 30 then
		local ok, msg = pcall(string.format, tostring(fmt), ...)
		conLogs[#conLogs + 1] = ok and msg or tostring(fmt)
	end
end
print = function(...)
	if #conLogs < 30 then
		local parts = { }
		for i = 1, select("#", ...) do parts[i] = tostring(select(i, ...)) end
		conLogs[#conLogs + 1] = table.concat(parts, " ")
	end
end
function ConPrintTable() end
function ConExecute() end
function ConClear() end
function SpawnProcess() end
function OpenURL() end
function SetProfiling() end
function Restart() end
function Exit() end
function TakeScreenshot() end
function GetCloudProvider() return nil end

arg = arg or { }

-- Hardened module / DLL / FFI sandbox
local l_require = require
local BLOCKED_MODULES = {
	["debug"] = true,
	["lcurl"] = true,
	["lcurl.safe"] = true,
	["ffi"] = true,
	["socket"] = true,
	["socket.http"] = true,
	["ssl.https"] = true,
}
local ALLOWED_C_MODULES = {
	["lua-utf8"] = true,
	["utf8"] = true,
	["lzip"] = true,
}
local BLOCKED_SENTINEL = { __nexus_blocked = true }
for modName, _ in pairs(BLOCKED_MODULES) do
	if package.preload then
		package.preload[modName] = nil
	end
	package.loaded[modName] = BLOCKED_SENTINEL
end
package.loadlib = function() return nil, "loadlib disabled" end

-- Restrict LuaJIT C DLL loaders (loaders[3] & loaders[4]) strictly to PoB2's safe helper DLLs
if type(package.loaders) == "table" then
	for idx = 3, #package.loaders do
		local origLoader = package.loaders[idx]
		if type(origLoader) == "function" then
			package.loaders[idx] = function(name)
				if type(name) ~= "string" then
					return "\n\tinvalid C module name"
				end
				local key = normalizePath(name):lower():gsub("/", "."):gsub("%.dll$", "")
				if not ALLOWED_C_MODULES[key] then
					return "\n\tC module '" .. key .. "' blocked by PoE2 Nexus sandbox"
				end
				return origLoader(name)
			end
		end
	end
end

function require(name)
	if type(name) ~= "string" then return nil end
	local key = normalizePath(name):lower():gsub("/", "."):gsub("%.lua$", "")
	if BLOCKED_MODULES[key] or key:sub(1, 6) == "lcurl." or key:sub(1, 7) == "socket." or key:sub(1, 6) == "debug." then
		return nil
	end
	local res = l_require(name)
	if res == BLOCKED_SENTINEL then
		return nil
	end
	return res
end

-- Confine filesystem, process, and bytecode execution before loading external scripts or XML
if os then
	os.execute = function() return -1 end
	os.remove = function() return nil, "disabled" end
	os.rename = function() return nil, "disabled" end
	os.tmpname = function() error("os.tmpname disabled") end
	os.exit = function() error("os.exit disabled") end
end
if io then
	-- Neuter stdio handles & stream helpers after capturing raw locals so sandboxed Lua
	-- cannot forge daemon stdout frames or desync stdin.
	io.stdin = nil
	io.stdout = nil
	io.stderr = nil
	io.read = function() return nil, "io.read disabled" end
	io.write = function() return nil, "io.write disabled" end
	io.flush = function() return true end
	io.close = function() return nil, "io.close disabled" end
	io.popen = function() return nil, "popen disabled" end
	io.tmpfile = function() return nil, "tmpfile disabled" end
	io.input = function() error("io.input disabled") end
	io.output = function() error("io.output disabled") end
	io.lines = function() error("io.lines disabled") end
	io.open = function(path, mode)
		local p = normalizePath(path)
		if type(p) ~= "string" or p == "" or p:find("[%c]") or p:find("..", 1, true) then
			return nil, "path rejected"
		end
		local m = tostring(mode or "r")
		local isWrite = m:find("[wa+]") ~= nil
		-- Catch both absolute ("C:/...", "/...") and Windows drive-relative ("C:foo") paths
		local isAbsOrDrive = p:match("^%a:") ~= nil or p:match("^/") ~= nil
		if isWrite then
			if isPathInside(p, NEXUS_USER_PATH) then
				return raw_io_open(path, mode)
			end
			return nil, "write access denied outside temp user dir"
		end
		if not isAbsOrDrive or isPathInside(p, NEXUS_INSTALL_PATH) or isPathInside(p, NEXUS_USER_PATH) then
			return raw_io_open(path, mode)
		end
		return nil, "read access denied outside PoB2 dir"
	end
end
debug = nil

loadfile = function(path)
	if type(path) ~= "string" or not isSafeRelativeModule(path) then
		return nil, "loadfile restricted"
	end
	return loadLuaTextFile(path)
end

dofile = function(path)
	local fn, err = loadfile(path)
	if not fn then
		error("dofile restricted: " .. tostring(err))
	end
	return fn()
end

loadstring = function(str, chunkname)
	if type(str) == "string" and str:sub(1, 1) == "\27" then
		return nil, "bytecode loading disabled"
	end
	return raw_loadstring(str, chunkname)
end

load = function(ld, chunkname, mode, env)
	if type(ld) == "string" then
		if ld:sub(1, 1) == "\27" then
			return nil, "bytecode loading disabled"
		end
		if raw_load then
			return raw_load(ld, chunkname, "t", env)
		end
		return raw_loadstring(ld, chunkname)
	elseif type(ld) == "function" then
		local checked = false
		local safeReader = function()
			local chunk = ld()
			if not checked and type(chunk) == "string" and #chunk > 0 then
				checked = true
				if chunk:sub(1, 1) == "\27" then
					error("bytecode loading disabled")
				end
			end
			return chunk
		end
		if raw_load then
			return raw_load(safeReader, chunkname, "t", env)
		end
	end
	return nil, "load restricted"
end

-- Strictly confine package.path and package.cpath without inheriting host LUA_PATH / LUA_CPATH
if isSafeInstallPath(NEXUS_INSTALL_PATH) then
	package.path = NEXUS_INSTALL_PATH .. "/lua/?.lua;" .. NEXUS_INSTALL_PATH .. "/lua/?/init.lua;" .. NEXUS_INSTALL_PATH .. "/?.lua"
	package.cpath = NEXUS_INSTALL_PATH .. "/?.dll"
elseif NEXUS_INSTALL_PATH and NEXUS_INSTALL_PATH ~= "" then
	if NEXUS_DAEMON_MODE == "1" then
		raw_stdout:write(DAEMON_FRAME_PREFIX .. '{"ok":false,"error":"Unsafe characters in NEXUS_INSTALL_PATH"}\n')
		raw_stdout:flush()
	else
		writeAll(NEXUS_RESP_PATH, '{"ok":false,"error":"Unsafe characters in NEXUS_INSTALL_PATH"}')
	end
	return
end

local isDaemon = (NEXUS_DAEMON_MODE == "1")
local json

local function encodeOneLine(obj)
	local encoded = json.encode(obj)
	return (encoded:gsub("[\r\n]", " "))
end

local function writeDaemonFrame(obj)
	raw_stdout:write(DAEMON_FRAME_PREFIX .. encodeOneLine(obj) .. "\n")
	raw_stdout:flush()
end

local function finishOneShot(obj)
	writeAll(NEXUS_RESP_PATH, json.encode(obj))
end

local ok_boot, boot_err = pcall(function()
	json = l_require("dkjson")

	local launchFn, launchErr = loadLuaTextFile("Launch.lua")
	if not launchFn then
		error("Failed loading Launch.lua: " .. tostring(launchErr))
	end
	launchFn()
	if launch then
		launch.CheckForUpdate = function() end
	end
	mainObject.continuousIntegrationMode = false
	runCallback("OnInit")
	runCallback("OnFrame")
	if mainObject.promptMsg then
		error("PoB2 failed to start: " .. tostring(mainObject.promptMsg))
	end

	local STAT_KEYS = {
		"FullDPS", "CombinedDPS", "TotalDPS", "AverageDamage",
		"Life", "EnergyShield", "Mana", "Spirit", "Armour", "Evasion",
		"FireResist", "ColdResist", "LightningResist", "ChaosResist",
		"FireResistTotal", "ColdResistTotal", "LightningResistTotal", "ChaosResistTotal",
		"TotalEHP", "MovementSpeedMod", "EffectiveMovementSpeedMod",
	}

	local function pickStats(output)
		local stats = { }
		if not output then return stats end
		for _, key in ipairs(STAT_KEYS) do
			local v = output[key]
			if type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge then
				stats[key] = v
			end
		end
		if stats.MovementSpeedMod == nil and stats.EffectiveMovementSpeedMod ~= nil then
			stats.MovementSpeedMod = stats.EffectiveMovementSpeedMod
		end
		return stats
	end

	local function currentBuild()
		return mainObject.main.modes["BUILD"]
	end

	local function loadBuildXml(xmlText)
		local previous = currentBuild()
		if previous then
			previous.itemsTab, previous.calcsTab = nil, nil
		end
		xmlText = (xmlText:gsub("^\239\187\191", ""))
		mainObject.main:SetMode("BUILD", false, "PoE2 Nexus", xmlText)
		runCallback("OnFrame")
		local build = currentBuild()
		if not build or not build.calcsTab or not build.calcsTab.mainOutput then
			return nil, "PoB2 could not calculate this build. diag=" .. json.encode({
				hasBuild = build ~= nil,
				hasItems = build ~= nil and build.itemsTab ~= nil,
				hasCalcs = build ~= nil and build.calcsTab ~= nil,
				hasMainOut = build ~= nil and build.calcsTab ~= nil and build.calcsTab.mainOutput ~= nil,
				mode = mainObject.main and mainObject.main.mode or "?",
				prompt = tostring(mainObject.promptMsg or ""),
				logs = conLogs,
			})
		end
		return build, nil
	end

	local function buildItemObject(itemText)
		if type(itemText) ~= "string" or itemText == "" then
			return nil, "Empty item text."
		end
		local cleaned = (itemText:gsub("^\239\187\191", ""):gsub("\r\n", "\n"))
		local okC, item = pcall(function() return new("Item"):Item(cleaned) end)
		if not okC then
			local okOld, itemOld = pcall(function() return new("Item", cleaned) end)
			if okOld and itemOld and itemOld.base then
				return itemOld, nil
			end
			return nil, "PoB2 item parse error: " .. tostring(item)
		end
		if item and item.base then
			if item.BuildModList and (not item.modList or #item.modList == 0) then
				pcall(function() item:BuildModList() end)
			end
			return item, nil
		end
		return nil, "PoB2 could not match item base type (" .. tostring(item and item.baseName or "unknown") .. ")."
	end

	local function activeWeaponSet(build)
		local mainEnv = build.calcsTab and build.calcsTab.mainEnv
		if mainEnv and type(mainEnv.weaponSet) == "number" then
			return mainEnv.weaponSet
		end
		local activeSet = build.itemsTab and build.itemsTab.activeItemSet
		if activeSet and type(activeSet.weaponSet) == "number" then
			return activeSet.weaponSet
		end
		return 1
	end

	local function slotAccepts(build, item, slotName, slot)
		local itemsTab = build.itemsTab
		local ws = activeWeaponSet(build)
		if not itemsTab:IsItemValidForSlot(item, slotName) then return false end
		if slot.inactive then return false end
		if slot.weaponSet and slot.weaponSet ~= ws then return false end
		if not slot.weaponSet and slot.shown and not slot.shown() then return false end
		return true
	end

	local function isAllocatedJewelSocket(build, item, slotName, slot)
		if not slot or not slot.nodeId or slot.inactive then return false end
		local alloc = build.spec and build.spec.allocNodes
		if not alloc or not alloc[slot.nodeId] then return false end
		local okValid, valid = pcall(function()
			return build.itemsTab:IsItemValidForSlot(item, slotName)
		end)
		return okValid and valid == true
	end

	local function applyLocalChanges(build, changes)
		local warnings = { }
		if type(changes) ~= "table" or #changes == 0 then
			return build, warnings
		end
		local itemsTab = build.itemsTab
		local ws = activeWeaponSet(build)
		for _, ch in ipairs(changes) do
			local rawText = type(ch) == "table" and (
				(type(ch.rawItemText) == "string" and ch.rawItemText)
				or (type(ch.itemText) == "string" and ch.itemText)
				or nil
			) or nil
			if type(ch) == "table" and type(ch.slot) == "string" and rawText then
				local slot = itemsTab.slots[ch.slot]
				if not slot then
					warnings[#warnings + 1] = "Skipped local change for unknown slot " .. ch.slot
				elseif slot.inactive then
					warnings[#warnings + 1] = "Skipped local change for inactive slot " .. ch.slot
				elseif slot.weaponSet and slot.weaponSet ~= ws then
					warnings[#warnings + 1] = "Skipped local change for " .. ch.slot .. " (inactive weapon set " .. tostring(slot.weaponSet) .. ", active=" .. tostring(ws) .. ")"
				else
					local it, parseErr = buildItemObject(rawText)
					if not it then
						warnings[#warnings + 1] = "Skipped local change for " .. ch.slot .. ": " .. tostring(parseErr or "invalid item")
					elseif slot.nodeId then
						if isAllocatedJewelSocket(build, it, ch.slot, slot) then
							itemsTab:AddItem(it, true)
							slot:SetSelItemId(it.id)
						else
							warnings[#warnings + 1] = "Skipped local change for unallocated or incompatible jewel socket " .. ch.slot
						end
					elseif itemsTab:IsItemValidForSlot(it, ch.slot) then
						itemsTab:AddItem(it, true)
						slot:SetSelItemId(it.id)
					else
						warnings[#warnings + 1] = "Skipped local change for " .. ch.slot .. ": invalid for slot"
					end
				end
			end
		end
		itemsTab:PopulateSlots()
		build.buildFlag = true
		runCallback("OnFrame")
		return currentBuild(), warnings
	end

	-- In-VM build cache for warm daemon mode (keyed by SHA-256 of XML + localChanges)
	local cachedBuildKey = nil
	local cachedState = nil

	local function ensureBuildState(req)
		local key = (type(req.buildKey) == "string" and req.buildKey ~= "") and req.buildKey or nil
		if isDaemon and key ~= nil and cachedBuildKey == key and cachedState ~= nil then
			return cachedState, nil
		end
		if type(req.xml) ~= "string" or req.xml == "" then
			return nil, "Missing or non-string PoB2 XML payload"
		end
		local build, loadErr = loadBuildXml(req.xml)
		if not build then
			cachedBuildKey = nil
			cachedState = nil
			return nil, loadErr or "Failed loading build XML"
		end
		local localChangeWarnings = { }
		if type(req.localChanges) == "table" and #req.localChanges > 0 then
			build, localChangeWarnings = applyLocalChanges(build, req.localChanges)
			if not build or not build.calcsTab or not build.calcsTab.mainOutput then
				cachedBuildKey = nil
				cachedState = nil
				return nil, "PoB2 could not recalculate after applying local changes."
			end
		end
		local ws = activeWeaponSet(build)
		local calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
		local useFullDPS = (calcBase and (calcBase.FullDPS or 0) > 0) or false
		local dpsStat = useFullDPS and "FullDPS" or "CombinedDPS"
		local baseStats = pickStats(calcBase)
		local st = {
			build = build,
			ws = ws,
			calcFunc = calcFunc,
			calcBase = calcBase,
			useFullDPS = useFullDPS,
			dpsStat = dpsStat,
			baseStats = baseStats,
			localChangeWarnings = localChangeWarnings,
		}
		if isDaemon and key ~= nil then
			cachedBuildKey = key
			cachedState = st
		end
		return st, nil
	end

	local function compareSingleItem(st, itemText, slotHint)
		local build = st.build
		local item, parseErr = buildItemObject(itemText or "")
		if not item then
			return { ok = false, error = parseErr or "PoB2 could not parse this item." }
		end
		local unsupported = { }
		for _, list in ipairs({ item.runeModLines, item.enchantModLines, item.implicitModLines, item.explicitModLines }) do
			for _, ml in ipairs(list or { }) do
				if ml.extra and ml.line then
					unsupported[#unsupported + 1] = ml.line
				end
			end
		end
		local isJewel = (item.type == "Jewel") or (item.base and item.base.type == "Jewel")
		local candidateSlots = { }
		local hintMatched = false

		if type(slotHint) == "string" and slotHint ~= "" then
			local hintSlot = build.itemsTab.slots[slotHint]
			if hintSlot then
				local accepted = false
				if isJewel then
					accepted = isAllocatedJewelSocket(build, item, slotHint, hintSlot)
				else
					accepted = (not hintSlot.nodeId)
						and (not slotHint:find("Jewel Socket", 1, true))
						and slotAccepts(build, item, slotHint, hintSlot)
				end
				if accepted then
					candidateSlots[#candidateSlots + 1] = { name = slotHint, slot = hintSlot }
					hintMatched = true
				end
			end
		end

		if not hintMatched then
			if isJewel then
				local jewelNames = { }
				for slotName, slot in pairs(build.itemsTab.slots) do
					if isAllocatedJewelSocket(build, item, slotName, slot) then
						jewelNames[#jewelNames + 1] = slotName
					end
				end
				table.sort(jewelNames)
				for i = 1, math.min(#jewelNames, 8) do
					local sName = jewelNames[i]
					candidateSlots[#candidateSlots + 1] = { name = sName, slot = build.itemsTab.slots[sName] }
				end
			else
				for slotName, slot in pairs(build.itemsTab.slots) do
					if not slot.nodeId and not slotName:find("Jewel Socket", 1, true) and slotAccepts(build, item, slotName, slot) then
						candidateSlots[#candidateSlots + 1] = { name = slotName, slot = slot }
					end
				end
			end
		end

		local slots = { }
		for _, entry in ipairs(candidateSlots) do
			local slotName = entry.name
			local slot = entry.slot
			local sel = build.itemsTab.items[slot.selItemId]
			local okCmp, out = pcall(function()
				return st.calcFunc({ repSlotName = slotName, repItem = item }, st.useFullDPS)
			end)
			if okCmp and out then
				slots[#slots + 1] = {
					slot = slotName,
					equipped = sel and sel.name or nil,
					stats = pickStats(out),
				}
			end
		end
		table.sort(slots, function(a, b) return a.slot < b.slot end)
		return {
			ok = true,
			itemName = item.name or "",
			weaponSet = st.ws,
			dpsStat = st.dpsStat,
			base = st.baseStats,
			slots = slots,
			unsupportedMods = unsupported,
			localChangeWarnings = st.localChangeWarnings,
		}
	end

	local function runAudit(st)
		local build = st.build
		local ws = st.ws
		local calcFunc = st.calcFunc
		local useFullDPS = st.useFullDPS
		local baseOutput = st.calcBase
		local dpsStat = st.dpsStat
		local baseStats = st.baseStats

		local impacts = { }
		for slotName, slot in pairs(build.itemsTab.slots) do
			if not slot.nodeId
				and not slot.inactive
				and slot.selItemId
				and slot.selItemId > 0
				and (not slot.weaponSet or slot.weaponSet == ws)
				and (slot.weaponSet or not slot.shown or slot.shown())
			then
				local okRm, outWithout = pcall(function()
					return calcFunc({ repSlotName = slotName, repItem = nil }, useFullDPS)
				end)
				if okRm and outWithout then
					impacts[slotName] = pickStats(outWithout)
				end
			end
		end

		-- Probe real marginal DPS % and EHP % per stat unit on a neutral belt/ring slot
		-- (avoids Amulet / Quiver / Ingenuity bonus-effect multipliers distorting stat weights)
		local STAT_PROBES = {
			{ key = "life",            unit = 100, line = "+100 to maximum Life" },
			{ key = "energyShield",    unit = 100, line = "+100 to maximum Energy Shield" },
			{ key = "mana",            unit = 100, line = "+100 to maximum Mana" },
			{ key = "spirit",          unit = 30,  line = "+30 to Spirit" },
			{ key = "fireRes",         unit = 30,  line = "+30% to Fire Resistance" },
			{ key = "coldRes",         unit = 30,  line = "+30% to Cold Resistance" },
			{ key = "lightningRes",    unit = 30,  line = "+30% to Lightning Resistance" },
			{ key = "chaosRes",        unit = 20,  line = "+20% to Chaos Resistance" },
			{ key = "str",             unit = 30,  line = "+30 to Strength" },
			{ key = "dex",             unit = 30,  line = "+30 to Dexterity" },
			{ key = "int",             unit = 30,  line = "+30 to Intelligence" },
			{ key = "moveSpeed",       unit = 15,  line = "15% increased Movement Speed" },
			{ key = "attackSpeed",     unit = 15,  line = "15% increased Attack Speed" },
			{ key = "castSpeed",       unit = 15,  line = "15% increased Cast Speed" },
			{ key = "critChance",      unit = 30,  line = "30% increased Critical Hit Chance" },
			{ key = "critDamage",      unit = 30,  line = "30% increased Critical Damage Bonus" },
			{ key = "spellDamage",     unit = 50,  line = "50% increased Spell Damage" },
			{ key = "physAttack",      unit = 20,  line = "Adds 15 to 25 Physical Damage to Attacks" },
			{ key = "fireAttack",      unit = 20,  line = "Adds 15 to 25 Fire Damage to Attacks" },
			{ key = "coldAttack",      unit = 20,  line = "Adds 15 to 25 Cold Damage to Attacks" },
			{ key = "lightningAttack", unit = 20,  line = "Adds 15 to 25 Lightning Damage to Attacks" },
			{ key = "spellSkills",     unit = 1,   line = "+1 to Level of all Spell Skills" },
			{ key = "projSkills",      unit = 1,   line = "+1 to Level of all Projectile Skills" },
			{ key = "meleeSkills",     unit = 1,   line = "+1 to Level of all Melee Skills" },
			{ key = "minionSkills",    unit = 1,   line = "+1 to Level of all Minion Skills" },
		}

		local function appendModToRaw(rawText, modLine)
			local cleaned = (rawText:gsub("\r\n", "\n"))
			local lines = { }
			local inserted = false
			for line in (cleaned .. "\n"):gmatch("(.-)\n") do
				if not inserted and (line:match("^%s*Corrupted%s*$") or line:match("^%s*Mirrored%s*$") or line:match("^%s*Sanctified%s*$")) then
					lines[#lines + 1] = modLine
					inserted = true
				end
				lines[#lines + 1] = line
			end
			if not inserted then
				lines[#lines + 1] = modLine
			end
			return table.concat(lines, "\n")
		end

		local function slotItemNameLower(slotName)
			local s = build.itemsTab.slots[slotName]
			local eq = s and s.selItemId and build.itemsTab.items[s.selItemId]
			return eq and type(eq.name) == "string" and eq.name:lower() or ""
		end
		local ring1Name = slotItemNameLower("Ring 1")
		local ring2Name = slotItemNameLower("Ring 2")
		local ring2Disabled = ring1Name:find("thief's torment", 1, true) ~= nil
			or ring2Name:find("kalandra's touch", 1, true) ~= nil
		local ring1Disabled = ring2Name:find("thief's torment", 1, true) ~= nil
			or ring1Name:find("kalandra's touch", 1, true) ~= nil

		local probeSlot = nil
		local baseRaw = nil
		for _, cand in ipairs({ "Belt", "Ring 2", "Ring 1" }) do
			local skip = (cand == "Ring 2" and ring2Disabled) or (cand == "Ring 1" and ring1Disabled)
			local sl = not skip and build.itemsTab.slots[cand] or nil
			if sl and not sl.nodeId and not sl.inactive and (not sl.shown or sl.shown()) then
				probeSlot = cand
				local eq = sl.selItemId and build.itemsTab.items[sl.selItemId]
				if eq and type(eq.raw) == "string" and eq.raw ~= "" then
					baseRaw = eq.raw
				else
					baseRaw = cand == "Belt"
						and "Rarity: NORMAL\nRawhide Belt\nImplicits: 0\n"
						or "Rarity: NORMAL\nIron Ring\nImplicits: 0\n"
				end
				break
			end
		end

		local statWeights = nil
		if probeSlot and baseRaw then
			local baseItem = buildItemObject(baseRaw)
			local probeBaseOut = baseOutput
			if baseItem then
				local okB, outB = pcall(function()
					return calcFunc({ repSlotName = probeSlot, repItem = baseItem }, useFullDPS)
				end)
				if okB and outB then probeBaseOut = outB end
			end
			local pBaseStats = pickStats(probeBaseOut)
			local baseDps = pBaseStats[dpsStat] or 0
			local baseEhp = pBaseStats.TotalEHP or 0
			local probes = { }

			for _, pr in ipairs(STAT_PROBES) do
				local modItem = buildItemObject(appendModToRaw(baseRaw, pr.line))
				if modItem then
					local okP, outP = pcall(function()
						return calcFunc({ repSlotName = probeSlot, repItem = modItem }, useFullDPS)
					end)
					if okP and outP then
						local ps = pickStats(outP)
						local dDps = (baseDps > 0 and ps[dpsStat]) and (((ps[dpsStat] - baseDps) / baseDps) * 100 / pr.unit) or 0
						local dEhp = (baseEhp > 0 and ps.TotalEHP) and (((ps.TotalEHP - baseEhp) / baseEhp) * 100 / pr.unit) or 0
						if dDps < 0.0001 and dDps > -0.0001 then dDps = 0 end
						if dEhp < 0.0001 and dEhp > -0.0001 then dEhp = 0 end
						probes[pr.key] = {
							dpsPct = math.floor(dDps * 100000 + 0.5) / 100000,
							ehpPct = math.floor(dEhp * 100000 + 0.5) / 100000,
							unit = pr.unit,
						}
					end
				end
			end

			statWeights = {
				source = "pob2_headless",
				dpsStat = dpsStat,
				baseDps = baseDps,
				baseEhp = baseEhp,
				probeSlot = probeSlot,
				probes = probes,
			}
		end

		return {
			ok = true,
			weaponSet = ws,
			dpsStat = dpsStat,
			stats = baseStats,
			withoutSlot = impacts,
			statWeights = statWeights,
			localChangeWarnings = st.localChangeWarnings,
		}
	end

	local function handleRequest(req)
		if type(req) ~= "table" then
			return { ok = false, error = "Malformed PoB2 request JSON" }
		end
		if req.action == "ping" then
			return { ok = true, pong = true, cachedBuildKey = cachedBuildKey }
		end
		local st, loadErr = ensureBuildState(req)
		if not st then
			return { ok = false, error = loadErr or "Failed loading build XML" }
		end
		if req.action == "inspect" then
			return {
				ok = true,
				weaponSet = st.ws,
				dpsStat = st.dpsStat,
				stats = st.baseStats,
			}
		end
		if req.action == "compare" then
			return compareSingleItem(st, req.itemText or "", req.slotHint)
		end
		if req.action == "batch_compare" then
			if type(req.items) ~= "table" then
				return { ok = false, error = "Missing items array for batch_compare" }
			end
			if #req.items > 12 or req.items[13] ~= nil then
				return { ok = false, error = "batch_compare supports at most 12 items per request" }
			end
			local results = { }
			for i = 1, #req.items do
				local entry = req.items[i]
				if type(entry) == "table" and type(entry.id) == "string" then
					local cmp = compareSingleItem(st, entry.itemText or "", entry.slotHint)
					if cmp.ok then
						results[#results + 1] = {
							id = entry.id,
							ok = true,
							result = cmp,
						}
					else
						results[#results + 1] = {
							id = entry.id,
							ok = false,
							error = cmp.error or "Comparison failed",
						}
					end
				end
			end
			return {
				ok = true,
				results = results,
			}
		end
		if req.action == "audit" then
			return runAudit(st)
		end
		return { ok = false, error = "Unknown PoB2 headless action: " .. tostring(req.action) }
	end

	if isDaemon then
		writeDaemonFrame({ ok = true, ready = true })
		while true do
			local line = raw_stdin:read("*l")
			if not line then break end
			line = (line:gsub("\r$", ""))
			if line ~= "" then
				conLogs = { }
				local okDec, req = pcall(json.decode, line)
				if not okDec or type(req) ~= "table" then
					writeDaemonFrame({ ok = false, error = "Malformed PoB2 daemon request JSON" })
				elseif req.action == "shutdown" then
					writeDaemonFrame({ ok = true, shutdown = true })
					break
				else
					local okRun, resp = pcall(handleRequest, req)
					if okRun and type(resp) == "table" then
						writeDaemonFrame(resp)
					else
						writeDaemonFrame({ ok = false, error = tostring(resp) })
					end
				end
			end
		end
		return
	end

	-- Classic one-shot file mode
	local reqRaw = readAll(NEXUS_REQ_PATH)
	if not reqRaw or reqRaw == "" then
		error("Empty PoB2 request file")
	end
	local req = json.decode(reqRaw)
	if type(req) ~= "table" then
		error("Malformed PoB2 request JSON")
	end
	finishOneShot(handleRequest(req))
end)

if not ok_boot then
	pcall(function()
		if isDaemon then
			if json then
				writeDaemonFrame({ ok = false, error = tostring(boot_err) })
			else
				local safe = tostring(boot_err):gsub('[\\"\r\n]', " ")
				raw_stdout:write(DAEMON_FRAME_PREFIX .. '{"ok":false,"error":"' .. safe .. '"}\n')
				raw_stdout:flush()
			end
		else
			if json then
				finishOneShot({ ok = false, error = tostring(boot_err) })
			else
				local safe = tostring(boot_err):gsub('[\\"\r\n]', " ")
				writeAll(NEXUS_RESP_PATH, '{"ok":false,"error":"' .. safe .. '"}')
			end
		end
	end)
end
