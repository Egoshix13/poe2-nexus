-- PoE2 Nexus — Minimal Read-Only Headless Host for Installed Path of Building 2
-- Stubs SimpleGraphic UI callbacks, blocks updater/network/process spawning,
-- isolates GetUserPath() to a throwaway temp dir (never touches real PoB2 files),
-- reads JSON request from NEXUS_REQ_PATH and writes JSON response to NEXUS_RESP_PATH.

local function readAll(path)
	local f = io.open(path, "rb")
	if not f then return nil end
	local data = f:read("*a")
	f:close()
	return data
end

local function writeAll(path, data)
	local f, err = io.open(path, "wb")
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
function StripEscapes(text) return text:gsub("%^%d", ""):gsub("%^x%x%x%x%x%x%x", "") end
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
	if not fileName:match("%.lua") then fileName = fileName .. ".lua" end
	local func, err = loadfile(fileName)
	if func then return func(...) end
	error("LoadModule() error loading '" .. fileName .. "': " .. err)
end
function PCall(func, ...)
	local ret = { pcall(func, ...) }
	if ret[1] then table.remove(ret, 1) return nil, unpack(ret) end
	return ret[2]
end
function PLoadModule(fileName, ...)
	if not fileName:match("%.lua") then fileName = fileName .. ".lua" end
	local func, err = loadfile(fileName)
	if func then return PCall(func, ...) end
	error("PLoadModule() error loading '" .. fileName .. "': " .. err)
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
function require(name)
	if name == "lcurl.safe" or name == "lcurl" then return nil end
	return l_require(name)
end

if NEXUS_INSTALL_PATH and NEXUS_INSTALL_PATH ~= "" then
	package.path = NEXUS_INSTALL_PATH .. "/lua/?.lua;" .. NEXUS_INSTALL_PATH .. "/lua/?/init.lua;" .. NEXUS_INSTALL_PATH .. "/?.lua;" .. package.path
	package.cpath = NEXUS_INSTALL_PATH .. "/?.dll;" .. package.cpath
end

local json = l_require("dkjson")

local function finish(obj)
	writeAll(NEXUS_RESP_PATH, json.encode(obj))
end

local ok_boot, boot_err = pcall(function()
	local reqRaw = readAll(NEXUS_REQ_PATH)
	if not reqRaw or reqRaw == "" then
		error("Empty PoB2 request file")
	end
	local req = json.decode(reqRaw)
	if type(req) ~= "table" then
		error("Malformed PoB2 request JSON")
	end

	dofile("Launch.lua")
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
		local cleaned = (itemText:gsub("\r\n", "\n"))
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
		if type(changes) ~= "table" or #changes == 0 then
			return build, nil
		end
		local itemsTab = build.itemsTab
		for _, ch in ipairs(changes) do
			if type(ch) == "table" and type(ch.slot) == "string" and type(ch.rawItemText) == "string" then
				local slot = itemsTab.slots[ch.slot]
				if slot and not slot.nodeId then
					local it = buildItemObject(ch.rawItemText)
					if it and itemsTab:IsItemValidForSlot(it, ch.slot) then
						itemsTab:AddItem(it, true)
						slot:SetSelItemId(it.id)
					end
				end
			end
		end
		itemsTab:PopulateSlots()
		build.buildFlag = true
		runCallback("OnFrame")
		return currentBuild(), nil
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

	if type(req.localChanges) == "table" and #req.localChanges > 0 then
		build = applyLocalChanges(build, req.localChanges)
		if not build or not build.calcsTab or not build.calcsTab.mainOutput then
			finish({ ok = false, error = "PoB2 could not recalculate after applying local changes." })
			return
		end
	end

	local ws = activeWeaponSet(build)
	local calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
	local useFullDPS = (calcBase and (calcBase.FullDPS or 0) > 0) or false
	local baseOutput = useFullDPS and calcFunc({ }, true) or calcBase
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
			if not slot.nodeId and slotAccepts(build, item, slotName, slot) then
				local sel = build.itemsTab.items[slot.selItemId]
				local out = calcFunc({ repSlotName = slotName, repItem = item }, useFullDPS)
				slots[#slots + 1] = {
					slot = slotName,
					equipped = sel and sel.name or nil,
					stats = pickStats(out),
				}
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
		})
		return
	end

	if req.action == "audit" then
		local impacts = { }
		for slotName, slot in pairs(build.itemsTab.slots) do
			if not slot.nodeId and slot.selItemId and slot.selItemId > 0 and (not slot.weaponSet or slot.weaponSet == ws) then
				local okRm, outWithout = pcall(function()
					return calcFunc({ repSlotName = slotName, repItem = nil }, useFullDPS)
				end)
				if okRm and outWithout then
					impacts[slotName] = pickStats(outWithout)
				end
			end
		end
		finish({
			ok = true,
			weaponSet = ws,
			dpsStat = dpsStat,
			stats = baseStats,
			withoutSlot = impacts,
		})
		return
	end

	finish({ ok = false, error = "Unknown PoB2 headless action: " .. tostring(req.action) })
end)

if not ok_boot then
	pcall(function()
		finish({ ok = false, error = tostring(boot_err) })
	end)
end
