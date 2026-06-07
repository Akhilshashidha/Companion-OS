# companion-os voice worker — uses Windows System.Speech (offline, no cloud)
# Outputs lines to stdout: READY: / WAKE:text / COMMAND:text / TIMEOUT: / ERROR:msg
Add-Type -AssemblyName System.Speech

$ErrorActionPreference = "Continue"
$FORCE_FILE = Join-Path $env:TEMP "companion-voice-force.txt"

# ── Initialise recogniser ────────────────────────────────────────────────────
$recognizer = $null
try {
    $enUS = [System.Globalization.CultureInfo]::GetCultureInfo("en-US")
    $recognizer = New-Object System.Speech.Recognition.SpeechRecognitionEngine($enUS)
} catch {
    try {
        $recognizer = New-Object System.Speech.Recognition.SpeechRecognitionEngine
    } catch {
        Write-Host "ERROR:init_failed"
        [Console]::Out.Flush()
        exit 1
    }
}

try {
    $recognizer.SetInputToDefaultAudioDevice()
} catch {
    Write-Host "ERROR:no_microphone"
    [Console]::Out.Flush()
    exit 2
}

# Lower rejection threshold so short wake-word phrases aren't dropped
try { $recognizer.UpdateRecognizerSetting("CFGConfidenceRejectionThreshold", 25) } catch { }

# ── Grammars ─────────────────────────────────────────────────────────────────
$wakeChoices = New-Object System.Speech.Recognition.Choices
@("hey sunny", "hey sinnu", "hey sinny", "hey sini") | ForEach-Object { $wakeChoices.Add($_) }
$wakeGb      = New-Object System.Speech.Recognition.GrammarBuilder($wakeChoices)
$wakeGrammar = New-Object System.Speech.Recognition.Grammar($wakeGb)
$wakeGrammar.Name = "wake"

$dictation = New-Object System.Speech.Recognition.DictationGrammar
$dictation.Name = "dictation"

# ── Grammar switcher ─────────────────────────────────────────────────────────
function Switch-To {
    param([System.Speech.Recognition.Grammar]$g)
    $recognizer.RecognizeAsyncStop()
    Unregister-Event -SourceIdentifier "VoiceRec" -ErrorAction SilentlyContinue
    Remove-Event  -SourceIdentifier "VoiceRec" -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 80
    $recognizer.UnloadAllGrammars()
    $recognizer.LoadGrammar($g)
    Register-ObjectEvent -InputObject $recognizer -EventName SpeechRecognized -SourceIdentifier "VoiceRec" | Out-Null
    $recognizer.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
}

# ── Boot in passive mode ─────────────────────────────────────────────────────
$mode            = "passive"
$awaitingChar    = "Sunny"
$commandDeadline = [DateTime]::MaxValue

$recognizer.LoadGrammar($wakeGrammar)
Register-ObjectEvent -InputObject $recognizer -EventName SpeechRecognized -SourceIdentifier "VoiceRec" | Out-Null
$recognizer.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)

Write-Host "READY:"
[Console]::Out.Flush()

# ── Main loop (polls every 80 ms) ────────────────────────────────────────────
while ($true) {

    # ── Handle speech events ─────────────────────────────────────────────────
    $evt = Get-Event -SourceIdentifier "VoiceRec" -ErrorAction SilentlyContinue
    if ($null -ne $evt) {
        $text = $evt.SourceEventArgs.Result.Text.Trim()
        Remove-Event -EventIdentifier $evt.EventIdentifier

        if ($mode -eq "passive") {
            $lower = $text.ToLower()
            if ($lower -match "sinnu|sinny|sini") { $awaitingChar = "Sinnu" } else { $awaitingChar = "Sunny" }
            Write-Host "WAKE:$text"
            [Console]::Out.Flush()
            $mode            = "command"
            $commandDeadline = [DateTime]::Now.AddSeconds(8)
            Switch-To $dictation

        } elseif ($mode -eq "command") {
            Write-Host "COMMAND:$text"
            [Console]::Out.Flush()
            $mode            = "passive"
            $commandDeadline = [DateTime]::MaxValue
            Switch-To $wakeGrammar
        }
    }

    # ── Command timeout ───────────────────────────────────────────────────────
    if ($mode -eq "command" -and [DateTime]::Now -gt $commandDeadline) {
        Write-Host "TIMEOUT:"
        [Console]::Out.Flush()
        $mode            = "passive"
        $commandDeadline = [DateTime]::MaxValue
        Switch-To $wakeGrammar
    }

    # ── Force-listen (Ctrl+Space) ─────────────────────────────────────────────
    if (Test-Path $FORCE_FILE) {
        try {
            $content = (Get-Content $FORCE_FILE -Raw).Trim()
            Remove-Item $FORCE_FILE -Force -ErrorAction SilentlyContinue
            if ($content -match "^force:(.+)$") {
                $awaitingChar = $Matches[1]
                if ($mode -ne "command") {
                    Write-Host "WAKE:forced"
                    [Console]::Out.Flush()
                    $mode            = "command"
                    $commandDeadline = [DateTime]::Now.AddSeconds(8)
                    Switch-To $dictation
                }
            }
        } catch { }
    }

    Start-Sleep -Milliseconds 80
}
