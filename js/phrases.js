// Ready phrases that need no connection. One line per phrase, in this order of languages.
export const PHRASE_ORDER = ['en', 'zh', 'yue', 'fr', 'es', 'id', 'ko', 'ja', 'th'];

export const PHRASES = [
  { id: 'basics', name: 'Basics', list: [
    ['Hello', '你好', '你好', 'Bonjour', 'Hola', 'Halo', '안녕하세요', 'こんにちは', 'สวัสดี'],
    ['Thank you very much', '非常感谢', '多謝晒', 'Merci beaucoup', 'Muchas gracias', 'Terima kasih banyak', '정말 감사합니다', 'ありがとうございます', 'ขอบคุณมาก'],
    ['Excuse me', '不好意思', '唔好意思', 'Excusez-moi', 'Disculpe', 'Permisi', '실례합니다', 'すみません', 'ขอโทษนะ'],
    ['I’m sorry', '对不起', '對唔住', 'Je suis désolé', 'Lo siento', 'Maaf', '죄송합니다', 'ごめんなさい', 'ขอโทษด้วย'],
    ['Yes', '是的', '係', 'Oui', 'Sí', 'Ya', '네', 'はい', 'ใช่'],
    ['No', '不是', '唔係', 'Non', 'No', 'Tidak', '아니요', 'いいえ', 'ไม่ใช่'],
    ['I don’t understand.', '我听不懂。', '我聽唔明。', 'Je ne comprends pas.', 'No entiendo.', 'Saya tidak mengerti.', '이해를 못 했어요.', 'わかりません。', 'ฉันไม่เข้าใจ'],
    ['Do you speak English?', '你会说英语吗？', '你識唔識講英文？', 'Parlez-vous anglais ?', '¿Habla inglés?', 'Apakah Anda bisa bahasa Inggris?', '영어 할 줄 아세요?', '英語を話せますか？', 'คุณพูดภาษาอังกฤษได้ไหม'],
    ['Please speak more slowly.', '请说慢一点。', '唔該講慢啲。', 'Parlez plus lentement, s’il vous plaît.', 'Hable más despacio, por favor.', 'Tolong bicara lebih pelan.', '조금 천천히 말씀해 주세요.', 'もう少しゆっくり話してください。', 'ช่วยพูดช้าลงหน่อย'],
    ['Please write it down.', '请写下来。', '唔該寫低俾我。', 'Écrivez-le, s’il vous plaît.', 'Escríbalo, por favor.', 'Tolong tuliskan.', '좀 적어 주세요.', '書いてください。', 'ช่วยเขียนให้หน่อย'],
    ['One moment, please.', '请稍等。', '唔該等一等。', 'Un instant, s’il vous plaît.', 'Un momento, por favor.', 'Tunggu sebentar.', '잠시만요.', '少々お待ちください。', 'รอสักครู่'],
    ['Can you help me?', '你能帮我一下吗？', '可唔可以幫吓我？', 'Pouvez-vous m’aider ?', '¿Me puede ayudar?', 'Bisa bantu saya?', '좀 도와주시겠어요?', '手伝っていただけますか？', 'ช่วยฉันหน่อยได้ไหม'],
    ['Where is the toilet?', '洗手间在哪里？', '洗手間喺邊度？', 'Où sont les toilettes ?', '¿Dónde está el baño?', 'Toiletnya di mana?', '화장실이 어디예요?', 'トイレはどこですか？', 'ห้องน้ำอยู่ที่ไหน'],
    ['What is your name?', '你叫什么名字？', '你叫咩名？', 'Comment vous appelez-vous ?', '¿Cómo se llama?', 'Siapa nama Anda?', '성함이 어떻게 되세요?', 'お名前は何ですか？', 'คุณชื่ออะไร'],
    ['Goodbye', '再见', '再見', 'Au revoir', 'Adiós', 'Sampai jumpa', '안녕히 계세요', 'さようなら', 'แล้วเจอกันใหม่'],
  ] },
  { id: 'travel', name: 'Getting around', list: [
    ['Please take me to this address.', '请送我到这个地址。', '唔該載我去呢個地址。', 'Emmenez-moi à cette adresse, s’il vous plaît.', 'Lléveme a esta dirección, por favor.', 'Tolong antar saya ke alamat ini.', '이 주소로 가 주세요.', 'この住所までお願いします。', 'ช่วยไปส่งที่ที่อยู่นี้หน่อย'],
    ['I’m lost. Where am I on the map?', '我迷路了。我在地图上的哪里？', '我蕩失咗路。我而家喺地圖邊度？', 'Je suis perdu. Où suis-je sur la carte ?', 'Me he perdido. ¿Dónde estoy en el mapa?', 'Saya tersesat. Saya ada di mana di peta ini?', '길을 잃었어요. 지금 여기가 지도에서 어디예요?', '道に迷いました。地図のどこにいますか？', 'ฉันหลงทาง ตอนนี้ฉันอยู่ตรงไหนในแผนที่'],
    ['Where is the station?', '车站在哪里？', '車站喺邊度？', 'Où est la gare ?', '¿Dónde está la estación?', 'Stasiunnya di mana?', '역이 어디예요?', '駅はどこですか？', 'สถานีอยู่ที่ไหน'],
    ['Where can I get a taxi?', '在哪里可以打车？', '喺邊度可以截的士？', 'Où puis-je trouver un taxi ?', '¿Dónde puedo tomar un taxi?', 'Di mana saya bisa naik taksi?', '택시는 어디서 타요?', 'タクシー乗り場はどこですか？', 'เรียกแท็กซี่ได้ที่ไหน'],
    ['How much is it to the airport?', '去机场多少钱？', '去機場要幾錢？', 'Combien coûte le trajet jusqu’à l’aéroport ?', '¿Cuánto cuesta ir al aeropuerto?', 'Berapa ongkos ke bandara?', '공항까지 얼마예요?', '空港までいくらですか？', 'ไปสนามบินราคาเท่าไหร่'],
    ['Does this go to the city centre?', '这趟车到市中心吗？', '呢班車去唔去市中心？', 'Est-ce que ça va au centre-ville ?', '¿Este va al centro?', 'Apakah ini ke pusat kota?', '이거 시내로 가요?', 'これは市の中心部に行きますか？', 'คันนี้ไปใจกลางเมืองไหม'],
    ['Please tell me when to get off.', '到站的时候请告诉我。', '到站嗰陣唔該話我知。', 'Dites-moi quand descendre, s’il vous plaît.', 'Avíseme cuándo bajar, por favor.', 'Tolong beri tahu saya kapan harus turun.', '내릴 때 알려 주세요.', '降りるところで教えてください。', 'ช่วยบอกด้วยว่าต้องลงตรงไหน'],
    ['One ticket, please.', '请给我一张票。', '唔該一張飛。', 'Un billet, s’il vous plaît.', 'Un boleto, por favor.', 'Satu tiket, ya.', '표 한 장 주세요.', '切符を一枚ください。', 'ขอตั๋วหนึ่งใบ'],
    ['What time does it leave?', '几点出发？', '幾點開？', 'À quelle heure part-il ?', '¿A qué hora sale?', 'Berangkat jam berapa?', '몇 시에 출발해요?', '何時に出発しますか？', 'ออกกี่โมง'],
    ['Please stop here.', '请在这里停。', '唔該喺度停。', 'Arrêtez-vous ici, s’il vous plaît.', 'Pare aquí, por favor.', 'Tolong berhenti di sini.', '여기서 세워 주세요.', 'ここで止めてください。', 'จอดตรงนี้'],
    ['Is it far? Can I walk there?', '远吗？可以走过去吗？', '遠唔遠？行唔行得到去？', 'C’est loin ? Je peux y aller à pied ?', '¿Está lejos? ¿Puedo ir a pie?', 'Jauh tidak? Bisa jalan kaki ke sana?', '멀어요? 걸어갈 수 있어요?', '遠いですか？歩いて行けますか？', 'ไกลไหม เดินไปได้ไหม'],
  ] },
  { id: 'food', name: 'Eating', list: [
    ['A table for two, please.', '两位，谢谢。', '唔該兩位。', 'Une table pour deux, s’il vous plaît.', 'Una mesa para dos, por favor.', 'Meja untuk dua orang, ya.', '두 명이요.', '二人です。', 'ขอโต๊ะสำหรับสองคน'],
    ['May I see the menu?', '可以看一下菜单吗？', '可唔可以睇吓餐牌？', 'Je peux voir la carte ?', '¿Me trae el menú?', 'Boleh lihat menunya?', '메뉴판 좀 주세요.', 'メニューを見せてください。', 'ขอดูเมนูหน่อย'],
    ['What do you recommend?', '有什么推荐的？', '有咩好介紹？', 'Que recommandez-vous ?', '¿Qué me recomienda?', 'Apa yang Anda rekomendasikan?', '뭐가 맛있어요?', 'おすすめは何ですか？', 'มีอะไรแนะนำบ้าง'],
    ['I’ll have this one, please.', '我要这个。', '我要呢個，唔該。', 'Je vais prendre ça, s’il vous plaît.', 'Quiero este, por favor.', 'Saya mau yang ini.', '이걸로 주세요.', 'これをください。', 'ขออันนี้'],
    ['Not spicy, please.', '请不要辣。', '唔該唔好辣。', 'Pas épicé, s’il vous plaît.', 'Sin picante, por favor.', 'Jangan pedas, ya.', '안 맵게 해 주세요.', '辛くしないでください。', 'ขอไม่เผ็ด'],
    ['I don’t eat meat.', '我不吃肉。', '我唔食肉。', 'Je ne mange pas de viande.', 'No como carne.', 'Saya tidak makan daging.', '저는 고기를 안 먹어요.', '肉は食べません。', 'ฉันไม่กินเนื้อสัตว์'],
    ['Does this contain pork?', '这个有猪肉吗？', '呢個有冇豬肉？', 'Est-ce qu’il y a du porc dedans ?', '¿Esto lleva cerdo?', 'Apakah ini mengandung babi?', '여기 돼지고기 들어가요?', 'これには豚肉が入っていますか？', 'อันนี้มีหมูไหม'],
    ['Water, please.', '请给我水。', '唔該俾杯水我。', 'De l’eau, s’il vous plaît.', 'Agua, por favor.', 'Minta air putih, ya.', '물 좀 주세요.', 'お水をください。', 'ขอน้ำเปล่า'],
    ['It’s delicious!', '很好吃！', '好好味！', 'C’est délicieux !', '¡Está delicioso!', 'Enak sekali!', '정말 맛있어요!', 'とてもおいしいです！', 'อร่อยมาก'],
    ['The bill, please.', '请结账。', '唔該埋單。', 'L’addition, s’il vous plaît.', 'La cuenta, por favor.', 'Minta bonnya, ya.', '계산해 주세요.', 'お会計をお願いします。', 'เช็คบิลด้วย'],
  ] },
  { id: 'shop', name: 'Shopping', list: [
    ['How much is this?', '这个多少钱？', '呢個幾多錢？', 'Combien ça coûte ?', '¿Cuánto cuesta esto?', 'Ini berapa harganya?', '이거 얼마예요?', 'これはいくらですか？', 'อันนี้ราคาเท่าไหร่'],
    ['That’s too expensive for me.', '对我来说太贵了。', '對我嚟講太貴喇。', 'C’est trop cher pour moi.', 'Es demasiado caro para mí.', 'Itu terlalu mahal buat saya.', '저한테는 너무 비싸요.', '私には高すぎます。', 'แพงเกินไปสำหรับฉัน'],
    ['Can you make it cheaper?', '可以便宜一点吗？', '可唔可以平啲？', 'Vous pouvez baisser un peu le prix ?', '¿Me puede hacer un descuento?', 'Bisa kurang harganya?', '좀 깎아 주실 수 있어요?', '少し安くなりますか？', 'ลดราคาหน่อยได้ไหม'],
    ['Can I pay by card?', '可以刷卡吗？', '可唔可以用卡？', 'Je peux payer par carte ?', '¿Puedo pagar con tarjeta?', 'Bisa bayar pakai kartu?', '카드 돼요?', 'カードで払えますか？', 'จ่ายด้วยบัตรได้ไหม'],
    ['Do you have a bigger one?', '有大一点的吗？', '有冇大啲嘅？', 'Vous l’avez en plus grand ?', '¿Tiene uno más grande?', 'Ada yang lebih besar?', '더 큰 거 있어요?', 'もっと大きいのはありますか？', 'มีใหญ่กว่านี้ไหม'],
    ['I’m just looking, thank you.', '我只是看看，谢谢。', '我睇吓先，唔該。', 'Je regarde seulement, merci.', 'Solo estoy mirando, gracias.', 'Saya cuma lihat-lihat, terima kasih.', '그냥 구경 중이에요. 감사합니다.', '見ているだけです。ありがとうございます。', 'ขอดูเฉยๆ ขอบคุณ'],
    ['May I have a receipt?', '可以给我收据吗？', '可唔可以俾張收據我？', 'Je peux avoir un reçu ?', '¿Me da un recibo?', 'Boleh minta struknya?', '영수증 주세요.', 'レシートをください。', 'ขอใบเสร็จด้วย'],
    ['Where is the cash machine?', '取款机在哪里？', '提款機喺邊度？', 'Où est le distributeur de billets ?', '¿Dónde está el cajero automático?', 'ATM-nya di mana?', '현금인출기가 어디 있어요?', 'ATMはどこですか？', 'ตู้เอทีเอ็มอยู่ที่ไหน'],
  ] },
  { id: 'stay', name: 'Hotel', list: [
    ['I have a booking.', '我有预订。', '我有訂房。', 'J’ai une réservation.', 'Tengo una reserva.', 'Saya sudah pesan kamar.', '예약했어요.', '予約しています。', 'ฉันจองไว้แล้ว'],
    ['Do you have a room for tonight?', '今晚有空房吗？', '今晚有冇房？', 'Avez-vous une chambre pour ce soir ?', '¿Tiene una habitación para esta noche?', 'Ada kamar untuk malam ini?', '오늘 밤 빈방 있어요?', '今晩、空いている部屋はありますか？', 'คืนนี้มีห้องว่างไหม'],
    ['What is the Wi-Fi password?', 'Wi-Fi 密码是多少？', 'Wi-Fi 密碼係咩？', 'Quel est le mot de passe du Wi-Fi ?', '¿Cuál es la contraseña del wifi?', 'Apa kata sandi Wi-Fi-nya?', '와이파이 비밀번호가 뭐예요?', 'Wi-Fiのパスワードは何ですか？', 'รหัสไวไฟคืออะไร'],
    ['What time is check-out?', '几点退房？', '幾點退房？', 'À quelle heure faut-il libérer la chambre ?', '¿A qué hora hay que dejar la habitación?', 'Check-out jam berapa?', '체크아웃은 몇 시예요?', 'チェックアウトは何時ですか？', 'เช็คเอาท์กี่โมง'],
    ['The air conditioning doesn’t work.', '空调坏了。', '冷氣壞咗。', 'La climatisation ne marche pas.', 'El aire acondicionado no funciona.', 'AC-nya tidak berfungsi.', '에어컨이 안 돼요.', 'エアコンが動きません。', 'แอร์ไม่ทำงาน'],
    ['May I leave my bags here?', '可以把行李寄存在这里吗？', '可唔可以擺低行李喺度？', 'Je peux laisser mes bagages ici ?', '¿Puedo dejar mi equipaje aquí?', 'Boleh titip tas di sini?', '짐을 여기 맡겨도 돼요?', '荷物を預けてもいいですか？', 'ฝากกระเป๋าไว้ที่นี่ได้ไหม'],
  ] },
  { id: 'health', name: 'Health', list: [
    ['I need a doctor.', '我需要看医生。', '我要睇醫生。', 'J’ai besoin d’un médecin.', 'Necesito un médico.', 'Saya perlu dokter.', '의사가 필요해요.', '医者に診てもらいたいです。', 'ฉันต้องพบหมอ'],
    ['Where is the nearest hospital?', '最近的医院在哪里？', '最近嘅醫院喺邊度？', 'Où est l’hôpital le plus proche ?', '¿Dónde está el hospital más cercano?', 'Di mana rumah sakit terdekat?', '가장 가까운 병원이 어디예요?', '一番近い病院はどこですか？', 'โรงพยาบาลที่ใกล้ที่สุดอยู่ที่ไหน'],
    ['Is there a pharmacy nearby?', '附近有药店吗？', '附近有冇藥房？', 'Y a-t-il une pharmacie près d’ici ?', '¿Hay una farmacia cerca?', 'Ada apotek di dekat sini?', '근처에 약국 있어요?', '近くに薬局はありますか？', 'แถวนี้มีร้านขายยาไหม'],
    ['It hurts here.', '这里疼。', '呢度痛。', 'J’ai mal ici.', 'Me duele aquí.', 'Di sini sakit.', '여기가 아파요.', 'ここが痛いです。', 'เจ็บตรงนี้'],
    ['I have a fever.', '我发烧了。', '我發燒。', 'J’ai de la fièvre.', 'Tengo fiebre.', 'Saya demam.', '열이 나요.', '熱があります。', 'ฉันมีไข้'],
    ['I have a stomach ache.', '我肚子疼。', '我肚痛。', 'J’ai mal au ventre.', 'Me duele el estómago.', 'Perut saya sakit.', '배가 아파요.', 'お腹が痛いです。', 'ฉันปวดท้อง'],
    ['I’m allergic to peanuts.', '我对花生过敏。', '我對花生敏感。', 'Je suis allergique aux cacahuètes.', 'Tengo alergia al cacahuate (maní).', 'Saya alergi kacang tanah.', '저는 땅콩 알레르기가 있어요.', '私はピーナッツアレルギーです。', 'ฉันแพ้ถั่วลิสง'],
    ['I’m allergic to seafood.', '我对海鲜过敏。', '我對海鮮敏感。', 'Je suis allergique aux fruits de mer.', 'Tengo alergia a los mariscos.', 'Saya alergi makanan laut.', '저는 해산물 알레르기가 있어요.', '私は海鮮アレルギーです。', 'ฉันแพ้อาหารทะเล'],
    ['I’m allergic to penicillin.', '我对青霉素过敏。', '我對盤尼西林敏感。', 'Je suis allergique à la pénicilline.', 'Tengo alergia a la penicilina.', 'Saya alergi penisilin.', '저는 페니실린 알레르기가 있어요.', '私はペニシリンアレルギーです。', 'ฉันแพ้ยาเพนิซิลลิน'],
    ['I have diabetes.', '我有糖尿病。', '我有糖尿病。', 'J’ai du diabète.', 'Tengo diabetes.', 'Saya menderita diabetes.', '저는 당뇨병이 있어요.', '私は糖尿病です。', 'ฉันเป็นเบาหวาน'],
    ['I take this medicine.', '我在吃这个药。', '我食緊呢隻藥。', 'Je prends ce médicament.', 'Tomo este medicamento.', 'Saya minum obat ini.', '이 약을 먹고 있어요.', 'この薬を飲んでいます。', 'ฉันกินยานี้อยู่'],
    ['How many times a day do I take it?', '一天吃几次？', '一日食幾多次？', 'Combien de fois par jour dois-je le prendre ?', '¿Cuántas veces al día lo tomo?', 'Diminum berapa kali sehari?', '하루에 몇 번 먹어요?', '一日に何回飲みますか？', 'ต้องกินวันละกี่ครั้ง'],
  ] },
  { id: 'help', name: 'Emergency', list: [
    ['Help!', '救命！', '救命呀！', 'Au secours !', '¡Socorro!', 'Tolong!', '도와주세요!', '助けて！', 'ช่วยด้วย!'],
    ['Call an ambulance!', '快叫救护车！', '快啲叫救護車！', 'Appelez une ambulance !', '¡Llame a una ambulancia!', 'Panggil ambulans!', '구급차를 불러 주세요!', '救急車を呼んでください！', 'เรียกรถพยาบาลด้วย!'],
    ['Call the police!', '快报警！', '快啲報警！', 'Appelez la police !', '¡Llame a la policía!', 'Panggil polisi!', '경찰을 불러 주세요!', '警察を呼んでください！', 'เรียกตำรวจด้วย!'],
    ['There’s a fire!', '着火了！', '火燭呀！', 'Au feu !', '¡Fuego!', 'Kebakaran!', '불이야!', '火事です！', 'ไฟไหม้!'],
    ['My passport was stolen.', '我的护照被偷了。', '我本護照俾人偷咗。', 'On m’a volé mon passeport.', 'Me han robado el pasaporte.', 'Paspor saya dicuri.', '여권을 도둑맞았어요.', 'パスポートを盗まれました。', 'พาสปอร์ตของฉันถูกขโมย'],
    ['I’ve lost my phone.', '我的手机丢了。', '我唔見咗部手機。', 'J’ai perdu mon téléphone.', 'He perdido mi teléfono.', 'Ponsel saya hilang.', '휴대폰을 잃어버렸어요.', '携帯電話をなくしました。', 'ฉันทำโทรศัพท์หาย'],
    ['I can’t breathe well.', '我呼吸困难。', '我唞唔到氣。', 'J’ai du mal à respirer.', 'Me cuesta respirar.', 'Saya sulit bernapas.', '숨쉬기가 힘들어요.', '息が苦しいです。', 'ฉันหายใจไม่ค่อยออก'],
    ['May I use your phone?', '可以借用一下你的电话吗？', '可唔可以借你個電話用吓？', 'Je peux utiliser votre téléphone ?', '¿Puedo usar su teléfono?', 'Boleh pinjam telepon Anda?', '전화 좀 써도 될까요?', '電話を貸していただけますか？', 'ขอยืมโทรศัพท์หน่อยได้ไหม'],
    ['Please contact my embassy.', '请联系我的大使馆。', '唔該聯絡我嘅大使館。', 'Contactez mon ambassade, s’il vous plaît.', 'Póngase en contacto con mi embajada, por favor.', 'Tolong hubungi kedutaan saya.', '저희 대사관에 연락해 주세요.', '私の大使館に連絡してください。', 'ช่วยติดต่อสถานทูตของฉันด้วย'],
  ] },
].map((g) => ({ ...g, list: g.list.map((row) => Object.fromEntries(row.map((text, i) => [PHRASE_ORDER[i], text]))) }));

/** Phrases that contain every word typed, in the reader's language, the other person's, or English. */
export function findPhrases(query, langs) {
  const fold = (s) => s.normalize('NFKD').replace(/\p{M}/gu, (m) => (/[\u0e00-\u0e7f\u3099\u309a]/.test(m) ? m : '')).toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  const fits = (g, p) => { const all = fold([g.name, p.en, ...langs.map((l) => p[l])].join(' ')); return words.every((w) => all.includes(w)); };
  return PHRASES.map((g) => ({ ...g, list: g.list.filter((p) => fits(g, p)) })).filter((g) => g.list.length);
}

const bare = (s) => s.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '');
let index;
/** A line that is one of these phrases, word for word, in another language. */
export function knownPhrase(text, from, to) {
  index ??= new Map(PHRASES.flatMap((g) => g.list.flatMap((p) => PHRASE_ORDER.map((l) => [`${l} ${bare(p[l])}`, p]))));
  return index.get(`${from} ${bare(text)}`)?.[to] || null;
}
