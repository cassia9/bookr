import { useCallback, useEffect, useState } from 'react'
import { enUS, ja, zhTW, type Locale } from 'date-fns/locale'

export type PublicLocale = 'zh-TW' | 'ja' | 'en'

const zhMessages = {
  'language.label': '語言',
  'language.zh': '繁體中文',
  'language.ja': '日本語',
  'language.en': 'English',
  'common.back': '返回',
  'common.loading': '載入中…',
  'common.items': '{count} 筆',
  'common.vouchers': '{count} 張',
  'common.lessons': '{count} 堂',
  'booking.myBookings': '我的預約',
  'booking.invalidLink': '無效的預約連結',
  'booking.notFound': '找不到此預約頁面',
  'booking.unavailable': '預約資料暫時無法載入，請稍後再試',
  'booking.paused': '此店家目前暫停線上預約',
  'booking.linkHelp': '請確認連結是否正確，或聯絡店家取得新連結',
  'booking.step.service': '服務',
  'booking.step.practitioner': '人員',
  'booking.step.date': '日期',
  'booking.step.time': '時段',
  'booking.step.details': '資料',
  'booking.error.conflict': '此時段剛被預約，請返回重新選擇時段',
  'booking.error.storeClosed': '店家當日休息，請返回選擇其他日期',
  'booking.error.tooSoon': '店家已更新最早可預約時間，請重新選擇時段',
  'booking.error.phoneConflict': '此電話已連結其他 LINE 帳號，請聯絡店家協助確認',
  'booking.error.phoneRegistered': '新電話已由其他客戶使用，請聯絡店家協助修改',
  'booking.error.lineExpired': 'LINE 登入已失效，請關閉此頁後從店家 LINE 重新開啟',
  'booking.error.lineUnavailable': 'LINE 驗證暫時無法使用，請稍後再試',
  'booking.error.lineNotConfigured': '店家 LINE 預約尚未完成設定，請聯絡店家',
  'booking.error.failed': '預約失敗，請稍後再試',
  'booking.error.system': '系統錯誤，請稍後再試',
  'booking.service.title': '選擇服務',
  'booking.service.subtitle': '依類別瀏覽，找到適合您的服務',
  'booking.service.empty': '目前尚無可預約服務',
  'booking.service.all': '全部',
  'booking.service.other': '其他服務',
  'booking.service.count': '{count} 項',
  'booking.service.minutes': '{count} 分鐘',
  'booking.service.categoryEmpty': '此類別目前沒有可預約服務',
  'booking.practitioner.title': '選擇從業人員',
  'booking.practitioner.subtitle': '可指定特定人員，或讓系統依可用時段自動安排',
  'booking.practitioner.any': '不指定（系統安排）',
  'booking.practitioner.anyHelp': '依您選擇的時段，安排最適合的人員',
  'booking.date.title': '選擇日期',
  'booking.date.subtitle': '可預約範圍：今天 ～ 2 個月內',
  'booking.date.allDay': '整日',
  'booking.time.title': '選擇時段',
  'booking.time.loadError': '可預約時段暫時無法載入，請稍後再試',
  'booking.time.empty': '此日期無可預約時段',
  'booking.time.emptyHelp': '請返回選擇其他日期',
  'booking.time.backToDate': '返回選擇日期',
  'booking.time.morning': '上午',
  'booking.time.afternoon': '下午',
  'booking.time.evening': '晚間',
  'booking.details.title': '確認預約資料',
  'booking.details.subtitle': '請確認預約內容並填寫聯絡資料',
  'booking.details.lineAvatar': 'LINE 頭像',
  'booking.details.lineConnected': 'LINE 身分已安全連結',
  'booking.details.lineConnectedHelp': '姓名已自動帶入，送出時會再次驗證',
  'booking.details.lineFriend': '已加入店家官方帳號，可接收預約成功與提醒推播。',
  'booking.details.lineFriendNeeded': '加入店家官方帳號才能接收通知',
  'booking.details.lineFriendNeededHelp': '不加好友仍可完成預約，只是不會收到 LINE 預約成功與提醒訊息。',
  'booking.details.addLineFriend': '加入或解除封鎖官方帳號',
  'booking.details.lineFriendUnknown': '暫時無法確認官方帳號好友狀態，不影響本次預約。',
  'booking.details.lineUnlinked': 'LINE 帳號未連結',
  'booking.details.lineUnlinkedHelp': '您仍可用一般網頁方式完成預約',
  'booking.details.name': '姓名',
  'booking.details.namePlaceholder': '請輸入您的姓名',
  'booking.details.nameError': '請輸入姓名',
  'booking.details.phone': '電話',
  'booking.details.phoneError': '請輸入有效的電話號碼',
  'booking.details.notes': '備註',
  'booking.details.optional': '（選填）',
  'booking.details.notesPlaceholder': '如有特殊需求或想告知事項，請在此填寫',
  'booking.details.submit': '確認預約',
  'booking.success.title': '預約成功！',
  'booking.success.pending': '⏳ 待店家確認',
  'booking.success.confirmed': '✅ 已確認預約',
  'booking.success.pendingHelp': '店家確認後您將收到通知，如急需確認請直接聯絡店家',
  'booking.success.dateTime': '日期時間',
  'booking.success.startsAt': '{time} 開始',
  'booking.success.practitioner': '從業人員',
  'booking.success.customer': '預約人',
  'booking.success.notes': '備註',
  'booking.success.number': '預約編號：',
  'booking.success.changeHelp': '如需更改或取消預約，請直接聯絡店家',
  'booking.success.rebook': '再預約一次',
  'center.loading': '正在安全載入您的預約資料',
  'center.outside.title': '請從 LINE 開啟',
  'center.outside.message': '為了保護您的預約資料，請從店家 LINE 官方帳號開啟「我的預約」。',
  'center.unlinked.title': '尚未綁定 LINE',
  'center.unlinked.message': '目前尚未建立這個 LINE 帳號與客戶資料的連結。您的既有預約資料沒有遺失，系統也沒有故障。',
  'center.unlinked.help': '完成一次 LINE 預約後，之後就能在這裡查看預約與商品券。',
  'center.unlinked.bind': '前往預約並完成綁定',
  'center.unlinked.later': '稍後再說',
  'center.unavailable.title': '客戶中心暫時無法開啟',
  'center.unavailable.invalid': '無效的客戶中心連結',
  'center.unavailable.notFound': '找不到此店家的客戶中心',
  'center.unavailable.notConfigured': '店家尚未完成 LINE 客戶中心設定',
  'center.unavailable.line': 'LINE 登入暫時無法使用，請稍後再試',
  'center.unavailable.expired': 'LINE 登入已失效，請關閉後重新開啟',
  'center.unavailable.data': '暫時無法讀取客戶資料，請稍後再試',
  'center.greeting': '嗨，{name}',
  'center.summary': '預約行程與剩餘堂數，都整理在這裡。',
  'center.lineAvatar': 'LINE 頭像',
  'center.bookings': '我的預約',
  'center.vouchers': '商品券',
  'center.offers': '好友禮',
  'center.offerEmpty': '目前沒有可使用的好友禮',
  'center.offer.available': '可使用',
  'center.offer.redeemed': '已核銷',
  'center.offer.expired': '已到期',
  'center.offer.code': '券碼 {code}',
  'center.offer.expires': '有效至 {date}',
  'center.offer.percent': '折 {value}%',
  'center.offer.fixed': '折抵 NT$ {value}',
  'center.offer.experience': '免費體驗',
  'center.upcoming': '接下來的預約',
  'center.upcomingEmpty': '目前沒有即將到來的預約',
  'center.history': '最近三個月',
  'center.balance': '商品券餘額',
  'center.voucherEmpty': '目前沒有商品券',
  'center.bookNext': '預約下一堂',
  'center.readOnly': '資料僅供查看，如需異動請聯絡店家。',
  'center.status.pending': '等待確認',
  'center.status.confirmed': '已確認',
  'center.status.completed': '已完成',
  'center.status.cancelled': '已取消',
  'center.status.noShow': '未到店',
  'center.voucher.redeemed': '已使用',
  'center.voucher.applied': '已套用商品券',
  'center.voucher.voided': '已作廢',
  'center.voucher.expired': '已到期',
  'center.voucher.available': '還有 {count} 堂可用',
  'center.voucher.progress': '已使用 {used} 堂 · 剩餘 {remaining} 堂',
  'center.voucher.purchaseDate': '購買日 {date}',
  'center.voucher.expires': '有效至 {date}',
  'center.voucher.neverExpires': '永久有效',
} as const

export type PublicMessageKey = keyof typeof zhMessages
type PublicMessages = Record<PublicMessageKey, string>

const jaMessages: PublicMessages = {
  'language.label': '言語', 'language.zh': '繁體中文', 'language.ja': '日本語', 'language.en': 'English',
  'common.back': '戻る', 'common.loading': '読み込み中…', 'common.items': '{count} 件', 'common.vouchers': '{count} 枚', 'common.lessons': '{count} 回',
  'booking.myBookings': '予約を確認', 'booking.invalidLink': '予約リンクが無効です', 'booking.notFound': 'この予約ページが見つかりません', 'booking.unavailable': '予約情報を読み込めません。しばらくしてからもう一度お試しください', 'booking.paused': '現在オンライン予約を停止しています', 'booking.linkHelp': 'リンクを確認するか、店舗へお問い合わせください',
  'booking.step.service': 'サービス', 'booking.step.practitioner': '担当者', 'booking.step.date': '日付', 'booking.step.time': '時間', 'booking.step.details': '情報',
  'booking.error.conflict': 'この時間は予約済みです。別の時間を選択してください', 'booking.error.storeClosed': 'この日は休業日です。別の日を選択してください', 'booking.error.tooSoon': '最短予約可能時間が更新されました。時間を選び直してください', 'booking.error.phoneConflict': 'この電話番号は別の LINE アカウントに連携されています。店舗へお問い合わせください', 'booking.error.phoneRegistered': 'この電話番号は別のお客様が使用しています。店舗へお問い合わせください', 'booking.error.lineExpired': 'LINE ログインの有効期限が切れました。ページを閉じ、店舗 LINE から開き直してください', 'booking.error.lineUnavailable': 'LINE 認証を利用できません。しばらくしてからお試しください', 'booking.error.lineNotConfigured': '店舗の LINE 予約設定が完了していません。店舗へお問い合わせください', 'booking.error.failed': '予約できませんでした。しばらくしてからお試しください', 'booking.error.system': 'システムエラーが発生しました。しばらくしてからお試しください',
  'booking.service.title': 'サービスを選択', 'booking.service.subtitle': 'カテゴリからサービスを選べます', 'booking.service.empty': '予約可能なサービスはありません', 'booking.service.all': 'すべて', 'booking.service.other': 'その他', 'booking.service.count': '{count} 件', 'booking.service.minutes': '{count} 分', 'booking.service.categoryEmpty': 'このカテゴリに予約可能なサービスはありません',
  'booking.practitioner.title': '担当者を選択', 'booking.practitioner.subtitle': '担当者を指定するか、空き時間に合わせて自動で割り当てます', 'booking.practitioner.any': '指定しない（自動割り当て）', 'booking.practitioner.anyHelp': '選択した時間に対応できる担当者を割り当てます',
  'booking.date.title': '日付を選択', 'booking.date.subtitle': '予約可能期間：本日から2か月先まで', 'booking.date.allDay': '終日',
  'booking.time.title': '時間を選択', 'booking.time.loadError': '予約可能時間を読み込めません。しばらくしてからお試しください', 'booking.time.empty': 'この日に予約可能な時間はありません', 'booking.time.emptyHelp': '別の日を選択してください', 'booking.time.backToDate': '日付を選び直す', 'booking.time.morning': '午前', 'booking.time.afternoon': '午後', 'booking.time.evening': '夕方',
  'booking.details.title': '予約内容の確認', 'booking.details.subtitle': '内容を確認し、連絡先を入力してください', 'booking.details.lineAvatar': 'LINE プロフィール画像', 'booking.details.lineConnected': 'LINE 本人確認済み', 'booking.details.lineConnectedHelp': 'お名前を自動入力しました。送信時に再確認します', 'booking.details.lineFriend': '店舗公式アカウントを追加済みです。予約通知を受け取れます。', 'booking.details.lineFriendNeeded': '通知を受け取るには公式アカウントを追加してください', 'booking.details.lineFriendNeededHelp': '追加しなくても予約できますが、LINE 通知は届きません。', 'booking.details.addLineFriend': '公式アカウントを追加／ブロック解除', 'booking.details.lineFriendUnknown': '友だち状態を確認できませんが、予約には影響しません。', 'booking.details.lineUnlinked': 'LINE アカウント未連携', 'booking.details.lineUnlinkedHelp': '通常のウェブ予約として続けられます', 'booking.details.name': 'お名前', 'booking.details.namePlaceholder': 'お名前を入力してください', 'booking.details.nameError': 'お名前を入力してください', 'booking.details.phone': '電話番号', 'booking.details.phoneError': '有効な電話番号を入力してください', 'booking.details.notes': '備考', 'booking.details.optional': '（任意）', 'booking.details.notesPlaceholder': 'ご要望があれば入力してください', 'booking.details.submit': '予約を確定',
  'booking.success.title': '予約が完了しました！', 'booking.success.pending': '⏳ 店舗確認待ち', 'booking.success.confirmed': '✅ 予約確定', 'booking.success.pendingHelp': '店舗確認後に通知します。お急ぎの場合は店舗へご連絡ください', 'booking.success.dateTime': '日時', 'booking.success.startsAt': '{time} 開始', 'booking.success.practitioner': '担当者', 'booking.success.customer': '予約者', 'booking.success.notes': '備考', 'booking.success.number': '予約番号：', 'booking.success.changeHelp': '変更・キャンセルは店舗へ直接ご連絡ください', 'booking.success.rebook': '続けて予約',
  'center.loading': '予約情報を安全に読み込んでいます', 'center.outside.title': 'LINE から開いてください', 'center.outside.message': '予約情報を保護するため、店舗の LINE 公式アカウントから「予約を確認」を開いてください。', 'center.unlinked.title': 'LINE はまだ連携されていません', 'center.unlinked.message': 'この LINE アカウントとお客様情報はまだ連携されていません。既存の予約情報が消えたわけではなく、システム障害でもありません。', 'center.unlinked.help': 'LINE から一度予約すると、次回から予約と回数券をここで確認できます。', 'center.unlinked.bind': '予約して LINE を連携', 'center.unlinked.later': 'あとで行う', 'center.unavailable.title': 'マイページを開けません', 'center.unavailable.invalid': 'マイページのリンクが無効です', 'center.unavailable.notFound': '店舗のマイページが見つかりません', 'center.unavailable.notConfigured': '店舗の LINE マイページ設定が完了していません', 'center.unavailable.line': 'LINE ログインを利用できません。しばらくしてからお試しください', 'center.unavailable.expired': 'LINE ログインの有効期限が切れました。閉じて開き直してください', 'center.unavailable.data': 'お客様情報を読み込めません。しばらくしてからお試しください',
  'center.greeting': 'こんにちは、{name}さん', 'center.summary': '予約と回数券の残数をまとめて確認できます。', 'center.lineAvatar': 'LINE プロフィール画像', 'center.navigation': 'マイページのメニュー', 'center.bookings': '予約', 'center.vouchers': '回数券', 'center.offers': '特典', 'center.offerEmpty': '利用できる特典はありません', 'center.offer.available': '利用可能', 'center.offer.redeemed': '使用済み', 'center.offer.expired': '期限切れ', 'center.offer.code': 'クーポンコード {code}', 'center.offer.expires': '{date}まで有効', 'center.offer.percent': '{value}% OFF', 'center.offer.fixed': '{value}円割引', 'center.offer.experience': '無料体験', 'center.upcoming': 'これからの予約', 'center.upcomingEmpty': '今後の予約はありません', 'center.history': '過去3か月', 'center.balance': '回数券残数', 'center.voucherEmpty': '回数券はありません', 'center.bookNext': '次の予約をする', 'center.readOnly': '変更が必要な場合は店舗へお問い合わせください。',
  'center.status.pending': '確認待ち', 'center.status.confirmed': '確定', 'center.status.completed': '完了', 'center.status.cancelled': 'キャンセル', 'center.status.noShow': '来店なし', 'center.voucher.redeemed': '使用済み', 'center.voucher.applied': '商品券を適用済み', 'center.voucher.voided': '無効', 'center.voucher.expired': '期限切れ', 'center.voucher.available': '残り {count} 回', 'center.voucher.progress': '使用済み {used} 回 · 残り {remaining} 回', 'center.voucher.purchaseDate': '購入日 {date}', 'center.voucher.expires': '有効期限 {date}', 'center.voucher.neverExpires': '無期限',
}

const enMessages: PublicMessages = {
  'language.label': 'Language', 'language.zh': '繁體中文', 'language.ja': '日本語', 'language.en': 'English',
  'common.back': 'Back', 'common.loading': 'Loading…', 'common.items': '{count}', 'common.vouchers': '{count}', 'common.lessons': '{count} sessions',
  'booking.myBookings': 'My bookings', 'booking.invalidLink': 'Invalid booking link', 'booking.notFound': 'This booking page could not be found', 'booking.unavailable': 'Booking information is temporarily unavailable. Please try again later.', 'booking.paused': 'Online booking is currently paused', 'booking.linkHelp': 'Check the link or contact the business for a new one',
  'booking.step.service': 'Service', 'booking.step.practitioner': 'Staff', 'booking.step.date': 'Date', 'booking.step.time': 'Time', 'booking.step.details': 'Details',
  'booking.error.conflict': 'That time was just booked. Please choose another time.', 'booking.error.storeClosed': 'The business is closed that day. Please choose another date.', 'booking.error.tooSoon': 'The earliest booking time has changed. Please choose another time.', 'booking.error.phoneConflict': 'This phone number is linked to another LINE account. Please contact the business.', 'booking.error.phoneRegistered': 'This phone number is already used by another customer. Please contact the business.', 'booking.error.lineExpired': 'Your LINE login has expired. Close this page and reopen it from the business LINE account.', 'booking.error.lineUnavailable': 'LINE verification is temporarily unavailable. Please try again later.', 'booking.error.lineNotConfigured': 'LINE booking setup is incomplete. Please contact the business.', 'booking.error.failed': 'Booking failed. Please try again later.', 'booking.error.system': 'System error. Please try again later.',
  'booking.service.title': 'Choose a service', 'booking.service.subtitle': 'Browse services by category', 'booking.service.empty': 'No services are available for booking', 'booking.service.all': 'All', 'booking.service.other': 'Other services', 'booking.service.count': '{count} available', 'booking.service.minutes': '{count} min', 'booking.service.categoryEmpty': 'No services are available in this category',
  'booking.practitioner.title': 'Choose a staff member', 'booking.practitioner.subtitle': 'Choose someone specific or let us match you by availability', 'booking.practitioner.any': 'No preference (auto assign)', 'booking.practitioner.anyHelp': 'We will assign an available staff member for your chosen time',
  'booking.date.title': 'Choose a date', 'booking.date.subtitle': 'Available from today through the next 2 months', 'booking.date.allDay': 'All day',
  'booking.time.title': 'Choose a time', 'booking.time.loadError': 'Available times could not be loaded. Please try again later.', 'booking.time.empty': 'No times are available on this date', 'booking.time.emptyHelp': 'Go back and choose another date', 'booking.time.backToDate': 'Choose another date', 'booking.time.morning': 'Morning', 'booking.time.afternoon': 'Afternoon', 'booking.time.evening': 'Evening',
  'booking.details.title': 'Confirm your booking', 'booking.details.subtitle': 'Review the details and enter your contact information', 'booking.details.lineAvatar': 'LINE profile image', 'booking.details.lineConnected': 'LINE identity securely connected', 'booking.details.lineConnectedHelp': 'Your name was filled in automatically and will be verified again when you book', 'booking.details.lineFriend': 'You added the official account and can receive booking notifications.', 'booking.details.lineFriendNeeded': 'Add the official account to receive notifications', 'booking.details.lineFriendNeededHelp': 'You can still book without adding it, but LINE notifications will not be sent.', 'booking.details.addLineFriend': 'Add or unblock the official account', 'booking.details.lineFriendUnknown': 'We cannot check your friend status right now. This will not affect your booking.', 'booking.details.lineUnlinked': 'LINE account not connected', 'booking.details.lineUnlinkedHelp': 'You can continue with a regular web booking', 'booking.details.name': 'Name', 'booking.details.namePlaceholder': 'Enter your name', 'booking.details.nameError': 'Please enter your name', 'booking.details.phone': 'Phone', 'booking.details.phoneError': 'Enter a valid phone number', 'booking.details.notes': 'Notes', 'booking.details.optional': '(optional)', 'booking.details.notesPlaceholder': 'Tell us about any special requests', 'booking.details.submit': 'Confirm booking',
  'booking.success.title': 'Booking complete!', 'booking.success.pending': '⏳ Awaiting confirmation', 'booking.success.confirmed': '✅ Booking confirmed', 'booking.success.pendingHelp': 'You will be notified after confirmation. Contact the business if you need an urgent answer.', 'booking.success.dateTime': 'Date & time', 'booking.success.startsAt': 'Starts at {time}', 'booking.success.practitioner': 'Staff', 'booking.success.customer': 'Customer', 'booking.success.notes': 'Notes', 'booking.success.number': 'Booking number: ', 'booking.success.changeHelp': 'Contact the business directly to change or cancel your booking', 'booking.success.rebook': 'Book another',
  'center.loading': 'Securely loading your booking information', 'center.outside.title': 'Open from LINE', 'center.outside.message': 'To protect your booking information, open “My bookings” from the business LINE official account.', 'center.unlinked.title': 'LINE is not connected yet', 'center.unlinked.message': 'This LINE account is not connected to your customer profile yet. Your existing bookings have not been lost, and the system is working normally.', 'center.unlinked.help': 'Complete one booking through LINE and you will be able to view bookings and passes here next time.', 'center.unlinked.bind': 'Book and connect LINE', 'center.unlinked.later': 'Maybe later', 'center.unavailable.title': 'Customer center unavailable', 'center.unavailable.invalid': 'Invalid customer center link', 'center.unavailable.notFound': 'This customer center could not be found', 'center.unavailable.notConfigured': 'LINE customer center setup is incomplete', 'center.unavailable.line': 'LINE login is temporarily unavailable. Please try again later.', 'center.unavailable.expired': 'Your LINE login has expired. Close and reopen this page.', 'center.unavailable.data': 'Your information is temporarily unavailable. Please try again later.',
  'center.greeting': 'Hi, {name}', 'center.summary': 'Your bookings and remaining pass sessions, all in one place.', 'center.lineAvatar': 'LINE profile image', 'center.navigation': 'Customer center navigation', 'center.bookings': 'My bookings', 'center.vouchers': 'My passes', 'center.offers': 'Welcome gifts', 'center.offerEmpty': 'No welcome gifts available', 'center.offer.available': 'Available', 'center.offer.redeemed': 'Redeemed', 'center.offer.expired': 'Expired', 'center.offer.code': 'Code {code}', 'center.offer.expires': 'Expires {date}', 'center.offer.percent': '{value}% off', 'center.offer.fixed': 'NT$ {value} off', 'center.offer.experience': 'Free experience', 'center.upcoming': 'Upcoming', 'center.upcomingEmpty': 'No upcoming bookings', 'center.history': 'Last 3 months', 'center.balance': 'Pass balance', 'center.voucherEmpty': 'No passes yet', 'center.bookNext': 'Book next session', 'center.readOnly': 'Contact the business if you need to make changes.',
  'center.status.pending': 'Pending', 'center.status.confirmed': 'Confirmed', 'center.status.completed': 'Completed', 'center.status.cancelled': 'Cancelled', 'center.status.noShow': 'No-show', 'center.voucher.redeemed': 'Redeemed', 'center.voucher.applied': 'Voucher applied', 'center.voucher.voided': 'Voided', 'center.voucher.expired': 'Expired', 'center.voucher.available': '{count} sessions available', 'center.voucher.progress': '{used} used · {remaining} remaining', 'center.voucher.purchaseDate': 'Purchased {date}', 'center.voucher.expires': 'Expires {date}', 'center.voucher.neverExpires': 'No expiry',
}

const messages: Record<PublicLocale, PublicMessages> = {
  'zh-TW': zhMessages,
  ja: jaMessages,
  en: enMessages,
}

const dateLocales: Record<PublicLocale, Locale> = {
  'zh-TW': zhTW,
  ja,
  en: enUS,
}

const STORAGE_KEY = 'bookr.public.locale'

export const publicLanguageOptions = [
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'ja', label: '日本語' },
  { value: 'en', label: 'English' },
]

export function normalizePublicLocale(value: string | null | undefined): PublicLocale | null {
  const normalized = value?.trim().toLowerCase()
  if (!normalized) return null
  if (normalized.startsWith('zh')) return 'zh-TW'
  if (normalized.startsWith('ja')) return 'ja'
  if (normalized.startsWith('en')) return 'en'
  return null
}

function initialLocale(): PublicLocale {
  if (typeof window === 'undefined') return 'en'
  const fromUrl = normalizePublicLocale(new URLSearchParams(window.location.search).get('lang'))
  if (fromUrl) return fromUrl
  const fromStorage = normalizePublicLocale(window.localStorage.getItem(STORAGE_KEY))
  if (fromStorage) return fromStorage
  for (const language of window.navigator.languages ?? [window.navigator.language]) {
    const detected = normalizePublicLocale(language)
    if (detected) return detected
  }
  return 'en'
}

export function usePublicI18n() {
  const [locale, setLocaleState] = useState<PublicLocale>(initialLocale)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const setLocale = useCallback((next: PublicLocale) => {
    setLocaleState(next)
    window.localStorage.setItem(STORAGE_KEY, next)
    const url = new URL(window.location.href)
    url.searchParams.set('lang', next)
    window.history.replaceState(window.history.state, '', url)
  }, [])

  const t = useCallback((key: PublicMessageKey, variables?: Record<string, string | number>) => {
    let text = messages[locale][key]
    if (!variables) return text
    for (const [name, value] of Object.entries(variables)) {
      text = text.replaceAll(`{${name}}`, String(value))
    }
    return text
  }, [locale])

  return { locale, setLocale, t, dateLocale: dateLocales[locale] }
}
