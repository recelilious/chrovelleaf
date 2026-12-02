$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Path (Join-Path $PSScriptRoot 'native-drag-target.cs') -ReferencedAssemblies System.Windows.Forms, System.Drawing
[NativeDragTarget]::Run()
