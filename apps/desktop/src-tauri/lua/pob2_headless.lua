-- PoE2 Nexus — Minimal Read-Only Headless Host for Installed Path of Building 2
-- Stubs SimpleGraphic UI callbacks, blocks updater/network/process spawning,
-- isolates GetUserPath() to a throwaway temp dir (never touches real PoB2 files),
-- reads JSON request from NEXUS_REQ_PATH and writes JSON response to NEXUS_RESP_PATH.

local raw_io_open = io.open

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
	-- Block precompiled Lua bytecode (\27Lua / \27LJ)
	if data:sub(1, 1) == "\27" then
		return nil, "bytecode loading disabled"
	end
	return loadstring(data, "@" .. path)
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

local l_require = require
local BLOCKED_MODULES = {
	["lcurl"] = true,
	["lcurl.safe"] = true,
	["ffi"] = true,
	["socket"] = true,
	["socket.http"] = true,
	["ssl.https"] = true,
}
package.loaded["lcurl"] = false
package.loaded["lcurl.safe"] = false
package.loaded["ffi"] = false
package.loadlib = function() return nil, "loadlib disabled" end
function require(name)
	if type(name) ~= "string" then return nil end
	local key = normalizePath(name):lower():gsub("/", "."):gsub("%.lua$", "")
	if BLOCKED_MODULES[key] or key:sub(1, 6) == "lcurl." then return nil end
	return l_require(name)
end

-- Confine filesystem/process access before loading external scripts or XML
if os then
	os.execute = function() return -1 end
	os.remove = function() return nil, "disabled" end
	os.rename = function() return nil, "disabled" end
	os.tmpname = function() error("os.tmpname disabled") end
	os.exit = function() error("os.exit disabled") end
end
if io then
	io.popen = function() return nil, "popen disabled" end
	io.open = function(path, mode)
		local p = normalizePath(path)
		if type(p) ~= "string" or p == "" or p:find("..", 1, true) then
			return nil, "path rejected"
		end
		local m = tostring(mode or "r")
		local isWrite = m:find("[wa+]") ~= nil
		local isAbs = p:match("^%a:/") ~= nil or p:match("^/") ~= nil
		if isWrite then
			if isPathInside(p, NEXUS_USER_PATH) then
				return raw_io_open(path, mode)
			end
			return nil, "write access denied outside temp user dir"
		end
		if not isAbs or isPathInside(p, NEXUS_INSTALL_PATH) or isPathInside(p, NEXUS_USER_PATH) then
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

if isSafeInstallPath(NEXUS_INSTALL_PATH) then
	package.path = NEXUS_INSTALL_PATH .. "/lua/?.lua;" .. NEXUS_INSTALL_PATH .. "/lua/?/init.lua;" .. NEXUS_INSTALL_PATH .. "/?.lua;" .. package.path
	package.cpath = NEXUS_INSTALL_PATH .. "/?.dll"
elseif NEXUS_INSTALL_PATH and NEXUS_INSTALL_PATH ~= "" then
	writeAll(NEXUS_RESP_PATH, '{"ok":false,"error":"Unsafe characters in NEXUS_INSTALL_PATH"}')
	return
end

local json
local function finish(obj)
	writeAll(NEXUS_RESP_PATH, json.encode(obj))
end

local ok_boot, boot_err = pcall(function()
	json = l_require("dkjson")
	local reqRaw = readAll(NEXUS_REQ_PATH)
	if not reqRaw or reqRaw == "" then
		error("Empty PoB2 request file")
	end
	local req = json.decode(reqRaw)
	if type(req) ~= "table" then
		error("Malformed PoB2 request JSON")
	end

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

	local function applyLocalChanges(build, changes)
		local warnings = { }
		if type(changes) ~= "table" or #changes == 0 then
			return build, warnings
		end
		local itemsTab = build.itemsTab
		local ws = activeWeaponSet(build)
		for _, ch in ipairs(changes) do
			if type(ch) == "table" and type(ch.slot) == "string" and type(ch.rawItemText) == "string" then
				local slot = itemsTab.slots[ch.slot]
				if slot and not slot.nodeId and not slot.inactive and (not slot.weaponSet or slot.weaponSet == ws) then
					local it, parseErr = buildItemObject(ch.rawItemText)
					if it and itemsTab:IsItemValidForSlot(it, ch.slot) then
						itemsTab:AddItem(it, true)
						slot:SetSelItemId(it.id)
					else
						warnings[#warnings + 1] = "Skipped local change for " .. ch.slot .. ": " .. tostring(parseErr or "invalid for slot")
					end
				end
			end
		end
		itemsTab:PopulateSlots()
		build.buildFlag = true
		runCallback("OnFrame")
		return currentBuild(), warnings
	end

	if type(req.xml) ~= "string" or req.xml == "" then
		finish({ ok = false, error = "Missing or non-string PoB2 XML payload" })
		return
	end
	local build, loadErr = loadBuildXml(req.xml)
	if not build then
		finish({ ok = false, error = loadErr or "Failed loading build XML" })
		return
	end

	local localChangeWarnings = { }
	if type(req.localChanges) == "table" and #req.localChanges > 0 then
		build, localChangeWarnings = applyLocalChanges(build, req.localChanges)
		if not build or not build.calcsTab or not build.calcsTab.mainOutput then
			finish({ ok = false, error = "PoB2 could not recalculate after applying local changes." })
			return
		end
	end

	local ws = activeWeaponSet(build)
	local calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
	local useFullDPS = (calcBase and (calcBase.FullDPS or 0) > 0) or false
	local baseOutput = calcBase
	local dpsStat = useFullDPS and "FullDPS" or "CombinedDPS"
	local baseStats = pickStats(baseOutput)

	if req.action == "inspect" then
		finish({
			ok = true,
			weaponSet = ws,
			dpsStat = dpsStat,
			stats = baseStats,
		})
		return
	end

	if req.action == "compare" then
		local item, parseErr = buildItemObject(req.itemText or "")
		if not item then
			finish({ ok = false, error = parseErr or "PoB2 could not parse this item." })
			return
		end
		local unsupported = { }
		for _, list in ipairs({ item.runeModLines, item.enchantModLines, item.implicitModLines, item.explicitModLines }) do
			for _, ml in ipairs(list or { }) do
				if ml.extra and ml.line then
					unsupported[#unsupported + 1] = ml.line
				end
			end
		end
		local slots = { }
		for slotName, slot in pairs(build.itemsTab.slots) do
			if not slot.nodeId and not slotName:find("Jewel Socket", 1, true) and slotAccepts(build, item, slotName, slot) then
				local sel = build.itemsTab.items[slot.selItemId]
				local okCmp, out = pcall(function()
					return calcFunc({ repSlotName = slotName, repItem = item }, useFullDPS)
				end)
				if okCmp and out then
					slots[#slots + 1] = {
						slot = slotName,
						equipped = sel and sel.name or nil,
						stats = pickStats(out),
					}
				end
			end
		end
		table.sort(slots, function(a, b) return a.slot < b.slot end)
		finish({
			ok = true,
			itemName = item.name or "",
			weaponSet = ws,
			dpsStat = dpsStat,
			base = baseStats,
			slots = slots,
			unsupportedMods = unsupported,
			localChangeWarnings = localChangeWarnings,
		})
		return
	end

	if req.action == "audit" then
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

		-- Probe real marginal DPS % and EHP % per stat unit on a neutral ring/belt slot
		-- (avoids Amulet / Quiver bonus-effect multipliers distorting stat weights)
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
				if not inserted and line:match("^%s*Corrupted%s*$") then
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

		-- Prefer a neutral slot that isn't disabled or overridden by ring-disabling/mirroring uniques
		-- (e.g. Kalandra's Touch mirrors Ring 1; Thief's Torment disables Ring 2).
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

		finish({
			ok = true,
			weaponSet = ws,
			dpsStat = dpsStat,
			stats = baseStats,
			withoutSlot = impacts,
			statWeights = statWeights,
			localChangeWarnings = localChangeWarnings,
		})
		return
	end

	finish({ ok = false, error = "Unknown PoB2 headless action: " .. tostring(req.action) })
end)

if not ok_boot then
	pcall(function()
		if json then
			finish({ ok = false, error = tostring(boot_err) })
		else
			local safe = tostring(boot_err):gsub('[\\"\r\n]', " ")
			writeAll(NEXUS_RESP_PATH, '{"ok":false,"error":"' .. safe .. '"}')
		end
	end)
end
