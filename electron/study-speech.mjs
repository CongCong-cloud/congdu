import {execFile} from 'node:child_process';
import path from 'node:path';

const speak=`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voices = $speaker.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'en' }
  $voice = $voices | Where-Object { $_.VoiceInfo.Culture.Name -eq 'en-US' } | Select-Object -First 1
  if (!$voice) { $voice = $voices | Select-Object -First 1 }
  if (!$voice) { throw 'No English voice is installed.' }
  $speaker.SelectVoice($voice.VoiceInfo.Name)
  $speaker.Speak($env:CONGDU_STUDY_SPEECH)
} finally {
  $speaker.Dispose()
}
`;

export function speakStudyText(text){
  if(!text.trim())throw new Error('没有可播放的文本。');
  const program=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  return new Promise((resolve,reject)=>{
    execFile(program,['-NoProfile','-NonInteractive','-Command',speak],{
      windowsHide:true,timeout:120000,env:{...process.env,CONGDU_STUDY_SPEECH:text}
    },error=>error?reject(new Error('无法播放发音，请检查 Windows 是否安装了英语语音。')):resolve());
  });
}
