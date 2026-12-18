
var names = String(vars.pastNames || "||").toLowerCase();
var name = String(vars.shortName || "").replace(/^\s+|\s+$/g, "").toLowerCase();
var selected = vars.selected === true;
var isRepeat = selected && name.length > 0 && names.indexOf("|" + name + "|") >= 0;
var ru = vars.runnerUp || {};
var ruName = String(ru.short_name || "").replace(/^\s+|\s+$/g, "").toLowerCase();
var hasRunner = selected && !isRepeat && ruName.length > 0 && ruName !== name && names.indexOf("|" + ruName + "|") < 0 && String(ru.spec || "").length > 0;
return { proceed: selected && !isRepeat, isRepeat: isRepeat, repeatOf: isRepeat ? String(vars.shortName) : "", hasRunner: hasRunner };
