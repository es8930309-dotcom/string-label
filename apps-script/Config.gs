/**
 * 設定.gs —— 嘉友體育 穿線取拍系統的「設定」
 * 店家資料、密碼、自動回覆、圖文選單都在這個檔案。
 * 以後更新程式只要換掉「程式碼.gs」，這個檔案不用動。
 */
const CONFIG = {
  // LINE Developers → Messaging API → Channel access token (long-lived)
  LINE_TOKEN: '在這裡貼上 Channel access token',
  // 自己設定一組店家密碼（標籤 App 要填一樣的），不要告訴客人
  API_KEY: '在這裡設定店家密碼',
  SHOP_NAME: '嘉友體育',
  SHOP_INFO: '🏸 嘉友體育\n📍 地址：（請填寫）\n🕘 營業時間：（請填寫）\n📞 電話：（請填寫）',
  // 圖文選單其他按鈕的回覆：左邊是按鈕送出的文字，右邊是機器人回覆的內容（\n 是換行，可以放網址）
  REPLIES: {
    '臨打團': '🏸 臨打團\n📅 時間：（請填寫）\n📍 地點：（請填寫）\n💰 費用：（請填寫）\n✍️ 報名方式：（請填寫）',
    '羽球團課': '🏸 羽球團課\n📚 課程內容：（請填寫）\n📅 上課時間：（請填寫）\n💰 費用：（請填寫）\n✍️ 報名方式：（請填寫）',
    '個別指導': '🏸 個別指導\n📚 內容：（請填寫）\n📅 時間：預約制（請填寫）\n💰 費用：（請填寫）\n✍️ 預約方式：（請填寫）',
  },
  // 訊息裡「有出現」左邊的字，就回覆右邊的內容（客人不用打得一字不差）
  KEYWORDS: {
    '羽技非凡': '🏸 羽技非凡教學\n課程介紹請看這裡 👇\nhttps://docs.google.com/document/d/12lt9tbdDTZVRmn1v_Ls2KL1tRTtnQpcpJK8Avu9tQB0/edit?usp=drive_link',
    '我想學球': '🏸 羽技非凡教學\n課程介紹請看這裡 👇\nhttps://docs.google.com/document/d/12lt9tbdDTZVRmn1v_Ls2KL1tRTtnQpcpJK8Avu9tQB0/edit?usp=drive_link',
  },
  // 訊息裡有出現這些字，就回覆客人的穿線紀錄（例如「我想穿線」）
  HISTORY_WORDS: ['穿線'],
};

// 圖文選單（四格）。換圖片或按鈕後，執行一次 setupRichMenu()
const RICH_MENU = {
  image: 'https://raw.githubusercontent.com/es8930309-dotcom/string-label/main/line-assets/richmenu-4.jpg',
  // [x, y, 寬, 高, 按下後送出的文字]（圖片大小 2500 × 1686，四格）
  areas: [
    [0, 0, 1250, 843, '臨打團'],
    [1250, 0, 1250, 843, '穿線紀錄'],
    [0, 843, 1250, 843, '我想學球'],
    [1250, 843, 1250, 843, '店面在哪'],
  ],
};
