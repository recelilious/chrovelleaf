# SPDX-License-Identifier: Apache-2.0
function Test-ChrovelleafQuotaState([string]$ProjectRoot) {
    (Test-Path -LiteralPath (Join-Path $ProjectRoot '.project-local/chat-map.json')) -or
        (Test-Path -LiteralPath (Join-Path $ProjectRoot '.project-local/quota/gate.json')) -or
        (Test-Path -LiteralPath (Join-Path $ProjectRoot '.project-local/quota/gate-write-block.json'))
}
