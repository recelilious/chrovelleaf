$ErrorActionPreference = 'Stop'
$appId = 'Chrovelleaf.Quota'
$group = 'quota'
$alert = $env:CHROVELLEAF_QUOTA_TOAST | ConvertFrom-Json
if ($alert.tag -cnotmatch '^[0-9a-f]{16}$') { throw 'Invalid quota toast tag' }

$manager = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.UI.Notifications.ToastNotifier, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.UI.Notifications.NotificationSetting, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.UI.Notifications.ToastNotificationHistory, Windows.UI.Notifications, ContentType = WindowsRuntime]
$toastType = [Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType = WindowsRuntime]
$notifier = $manager::CreateToastNotifier($appId)
$setting = $notifier.Setting
if ($null -ne $setting -and $setting -ne 'Enabled') { throw "Quota notifications are disabled: $setting" }

# A pending alert can be retried after a crash between Show and the ledger write.
$history = $manager::History
if ($history.GetHistory($appId) | Where-Object { $_.Tag -eq $alert.tag -and $_.Group -eq $group }) { return }

$title = if ($alert.threshold -eq 80) { 'Chrovelleaf paused for quota' } else { 'Chrovelleaf quota warning' }
$reset = if ($alert.resetAt) {
    $when = [DateTimeOffset]::Parse($alert.resetAt).ToLocalTime()
    "Resets $($when.ToString('g')) $($when.ToString('zzz'))"
} else { 'Reset time unavailable' }
$usage = "$($alert.usedPercent)% used - $($alert.window)"

$xmlType = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$xml = $xmlType::new()
$xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text/><text/><text/></binding></visual></toast>')
$elements = $xml.GetElementsByTagName('text')
$null = $elements.Item(0).AppendChild($xml.CreateTextNode($title))
$null = $elements.Item(1).AppendChild($xml.CreateTextNode($usage))
$null = $elements.Item(2).AppendChild($xml.CreateTextNode($reset))
$toast = $toastType::new($xml)
$toast.Tag = $alert.tag
$toast.Group = $group
$notifier.Show($toast)
