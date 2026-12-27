/**
 * Hindi and Hinglish. Everything WhatsThis writes is English first, then swapped on screen, sentence
 * by sentence. A sentence that isn't in the list stays in English. Messages for your AI are never changed.
 *
 * {a} is a name or number and stays as it is. {A} is a piece that is looked up too ("a button").
 */
export type Lang = 'en' | 'hinglish' | 'hi'
export const LANGS: [Lang, string][] = [['en', 'English'], ['hinglish', 'Hinglish'], ['hi', 'हिन्दी']]

const P: [string, string, string][] = [
  // what it is
  ['This is {A} that says "{b}"', 'Yeh {A} hai jis par "{b}" likha hai', 'यह {A} है जिस पर "{b}" लिखा है'],
  ['This is {A}', 'Yeh {A} hai', 'यह {A} है'],
  ['{A} that says "{b}"', '{A} jis par "{b}" likha hai', '{A} जिस पर "{b}" लिखा है'],
  ['a button', 'ek button', 'एक बटन'], ['a link', 'ek link', 'एक लिंक'], ['a form', 'ek form', 'एक फ़ॉर्म'], ['a picture', 'ek photo', 'एक तस्वीर'], ['a heading', 'ek heading', 'एक शीर्षक'],
  ['a paragraph', 'ek paragraph', 'एक पैराग्राफ़'], ['a list', 'ek list', 'एक सूची'], ['an item in a list', 'list ki ek cheez', 'सूची की एक चीज़'], ['a dropdown', 'ek dropdown', 'एक ड्रॉपडाउन'],
  ['a text box', 'likhne ka box', 'लिखने का बॉक्स'], ['an email box', 'email ka box', 'ईमेल का बॉक्स'], ['a password box', 'password ka box', 'पासवर्ड का बॉक्स'], ['a number box', 'number ka box', 'नंबर का बॉक्स'], ['a search box', 'search ka box', 'खोज का बॉक्स'],
  ['a checkbox', 'ek checkbox', 'एक चेकबॉक्स'], ['a submit button', 'form bhejne ka button', 'फ़ॉर्म भेजने का बटन'], ['a section', 'page ka ek hissa', 'पेज का एक हिस्सा'], ['a piece of text', 'thoda sa text', 'थोड़ा सा टेक्स्ट'],
  ['a box that groups things', 'ek box jisme cheezein rakhi hain', 'एक बॉक्स जिसमें चीज़ें रखी हैं'], ['the navigation menu', 'menu', 'मेन्यू'], ['the top part of the page', 'page ka upar wala hissa', 'पेज का ऊपर वाला हिस्सा'], ['the bottom part of the page', 'page ka neeche wala hissa', 'पेज का नीचे वाला हिस्सा'], ['the main part of the page', 'page ka main hissa', 'पेज का मुख्य हिस्सा'], ['an icon or drawing', 'ek icon', 'एक आइकन'], ['this page', 'yeh page', 'यह पेज'], ['opening this page', 'is page ka khulna', 'इस पेज का खुलना'],
  // the card
  ['Its code is in {a}, line {b}.', 'Iska code {a} mein hai, line {b}.', 'इसका कोड {a} में है, लाइन {b}।'],
  ['It is drawn by the {a} part of your app, which sits inside {b}.', 'Ise aapke app ka {a} hissa banata hai, jo {b} ke andar hai.', 'इसे आपके ऐप का {a} हिस्सा बनाता है, जो {b} के अंदर है।'],
  ['It is drawn by the {a} part of your app.', 'Ise aapke app ka {a} hissa banata hai.', 'इसे आपके ऐप का {a} हिस्सा बनाता है।'],
  ['Your server makes this part before the page reaches your browser.', 'Yeh hissa aapka server pehle hi bana deta hai, page browser tak aane se pehle.', 'यह हिस्सा आपका सर्वर पहले ही बना देता है, पेज ब्राउज़र तक आने से पहले।'],
  ['It only shows things. Nothing runs when you click it.', 'Yeh sirf dikhata hai. Click karne par kuch nahi chalta.', 'यह सिर्फ़ दिखाता है। क्लिक करने पर कुछ नहीं चलता।'],
  ['Open this line in VS Code', 'Yeh line VS Code mein kholo', 'यह लाइन VS Code में खोलें'],
  ['Code behind it: {a}', 'Iske peeche ka code: {a}', 'इसके पीछे का कोड: {a}'],
  ['Reading the code behind it...', 'Iske peeche ka code padh raha hai...', 'इसके पीछे का कोड पढ़ रहा है...'],
  ['Do it for real and watch', 'Sach mein karo aur dekho', 'सच में करें और देखें'], ['Do it again', 'Phir se karo', 'फिर से करें'], ['Watching...', 'Dekh raha hai...', 'देख रहा है...'],
  ['This works like a normal click, so it may save data or call your server.', 'Yeh asli click jaisa hai, toh data save ho sakta hai ya server ko call ja sakti hai.', 'यह असली क्लिक जैसा है, तो डेटा सेव हो सकता है या सर्वर को कॉल जा सकती है।'],
  ['What really happened:', 'Sach mein kya hua:', 'सच में क्या हुआ:'],
  ['Where the data goes:', 'Data kahan jaata hai:', 'डेटा कहाँ जाता है:'], ['What could break:', 'Kya toot sakta hai:', 'क्या टूट सकता है:'], ['Where its data comes from:', 'Iska data kahan se aata hai:', 'इसका डेटा कहाँ से आता है:'],
  ['Copy a fix prompt', 'Fix karne ka prompt copy karo', 'ठीक करने का प्रॉम्प्ट कॉपी करें'], ['Copy a small fix prompt', 'Chhota fix prompt copy karo', 'छोटा प्रॉम्प्ट कॉपी करें'], ['Copy a question for your AI', 'Apne AI ke liye sawaal copy karo', 'अपने AI के लिए सवाल कॉपी करें'], ['Copy a message for your AI', 'Apne AI ke liye message copy karo', 'अपने AI के लिए संदेश कॉपी करें'],
  ['Copied. Paste it into your AI tool.', 'Copy ho gaya. Apne AI tool mein paste karo.', 'कॉपी हो गया। अपने AI टूल में पेस्ट करें।'], ["Couldn't copy. Try again.", 'Copy nahi hua. Phir se try karo.', 'कॉपी नहीं हुआ। फिर से कोशिश करें।'], ["That didn't work. Try again.", 'Nahi hua. Phir se try karo.', 'नहीं हुआ। फिर से कोशिश करें।'],
  ["Something's wrong with this", 'Isme kuch gadbad hai', 'इसमें कुछ गड़बड़ है'], ["What's wrong? (you can leave this empty)", 'Kya gadbad hai? (khaali bhi chhod sakte ho)', 'क्या गड़बड़ है? (खाली भी छोड़ सकते हैं)'],
  ['Explained by WhatsThis, from your code (no AI model).', 'WhatsThis ne aapke code se samjhaya (koi AI model nahi).', 'WhatsThis ने आपके कोड से समझाया (कोई AI मॉडल नहीं)।'], ['Explained by {a}', 'Samjhaya: {a}', 'समझाया: {a}'],
  // events
  ['When you click it:', 'Jab aap click karte ho:', 'जब आप क्लिक करते हैं:'], ['When you submit it:', 'Jab aap form bhejte ho:', 'जब आप फ़ॉर्म भेजते हैं:'], ['When you change it:', 'Jab aap ise badalte ho:', 'जब आप इसे बदलते हैं:'], ['When you type in it:', 'Jab aap isme likhte ho:', 'जब आप इसमें लिखते हैं:'], ['When you click it, it sends the form:', 'Click karne par form chala jaata hai:', 'क्लिक करने पर फ़ॉर्म चला जाता है:'],
  ['When you click it, your app runs the function {a}.', 'Click karne par aapka app {a} function chalata hai.', 'क्लिक करने पर आपका ऐप {a} फ़ंक्शन चलाता है।'], ['When you click it, your app runs an unnamed function.', 'Click karne par aapka app ek function chalata hai.', 'क्लिक करने पर आपका ऐप एक फ़ंक्शन चलाता है।'],
  ['Every time someone opens this page:', 'Har baar jab koi yeh page kholta hai:', 'हर बार जब कोई यह पेज खोलता है:'], ['When this part first appears:', 'Jab yeh hissa pehli baar dikhta hai:', 'जब यह हिस्सा पहली बार दिखता है:'], ['When you build your app:', 'Jab aap app build karte ho:', 'जब आप ऐप बिल्ड करते हैं:'], ['When you build your app, and again after {a} seconds:', 'Jab aap app build karte ho, aur phir har {a} second baad:', 'जब आप ऐप बिल्ड करते हैं, और फिर हर {a} सेकंड बाद:'],
  ['Every time your server draws this part:', 'Har baar jab aapka server yeh hissa banata hai:', 'हर बार जब आपका सर्वर यह हिस्सा बनाता है:'],
  // steps
  ['Your app runs "{a}" from another file ({b}).', 'Aapka app doosri file ({b}) se "{a}" chalata hai.', 'आपका ऐप दूसरी फ़ाइल ({b}) से "{a}" चलाता है।'], ['Your app runs "{a}".', 'Aapka app "{a}" chalata hai.', 'आपका ऐप "{a}" चलाता है।'], ['Your app runs "{a}", code that other parts of your app share.', 'Aapka app "{a}" chalata hai. Yeh code app ke doosre hisse bhi use karte hain.', 'आपका ऐप "{a}" चलाता है। यह कोड ऐप के दूसरे हिस्से भी इस्तेमाल करते हैं।'], ['Your app runs a few lines written right on it.', 'Aapka app isi par likhi kuch lines chalata hai.', 'आपका ऐप इसी पर लिखी कुछ लाइनें चलाता है।'],
  ['It runs "{a}" from another file ({b}).', 'Yeh doosri file ({b}) se "{a}" chalata hai.', 'यह दूसरी फ़ाइल ({b}) से "{a}" चलाता है।'], ['It runs "{a}", code that other parts of your app share.', 'Yeh "{a}" chalata hai. Yeh code app ke doosre hisse bhi use karte hain.', 'यह "{a}" चलाता है। यह कोड ऐप के दूसरे हिस्से भी इस्तेमाल करते हैं।'], ['It runs "{a}" on your server.', 'Yeh aapke server par "{a}" chalata hai.', 'यह आपके सर्वर पर "{a}" चलाता है।'], ['It runs "{a}".', 'Yeh "{a}" chalata hai.', 'यह "{a}" चलाता है।'],
  ['Your server gets the page ready first, with "{a}".', 'Pehle aapka server "{a}" se page taiyaar karta hai.', 'पहले आपका सर्वर "{a}" से पेज तैयार करता है।'],
  ['It asks a server for data: {a}', 'Yeh server se data maangta hai: {a}', 'यह सर्वर से डेटा माँगता है: {a}'], ['That asks a server for data: {a}', 'Woh server se data maangta hai: {a}', 'वह सर्वर से डेटा माँगता है: {a}'], ['It sends data to a server: {a}', 'Yeh server ko data bhejta hai: {a}', 'यह सर्वर को डेटा भेजता है: {a}'], ['That sends data to a server: {a}', 'Woh server ko data bhejta hai: {a}', 'वह सर्वर को डेटा भेजता है: {a}'],
  ['Your server asks another server for data: {a}', 'Aapka server doosre server se data maangta hai: {a}', 'आपका सर्वर दूसरे सर्वर से डेटा माँगता है: {a}'], ['Your server answers that with the code in {a}.', 'Aapka server {a} ke code se jawaab deta hai.', 'आपका सर्वर {a} के कोड से जवाब देता है।'],
  ['{A} adds a new row to the "{b}" table in your database.', '{A} database ki "{b}" table mein nayi row jodta hai.', '{A} डेटाबेस की "{b}" टेबल में नई पंक्ति जोड़ता है।'], ['{A} reads rows from the "{b}" table in your database.', '{A} database ki "{b}" table se data padhta hai.', '{A} डेटाबेस की "{b}" टेबल से डेटा पढ़ता है।'], ['{A} changes rows in the "{b}" table in your database.', '{A} database ki "{b}" table mein data badalta hai.', '{A} डेटाबेस की "{b}" टेबल में डेटा बदलता है।'], ['{A} deletes rows from the "{b}" table in your database.', '{A} database ki "{b}" table se data hata deta hai.', '{A} डेटाबेस की "{b}" टेबल से डेटा हटा देता है।'],
  ['Your server', 'Aapka server', 'आपका सर्वर'], ['It', 'Yeh', 'यह'], ['That', 'Woh', 'वह'],
  ['{A} opens or closes something on the page, like a pop-up or a menu ("{b}").', '{A} page par kuch kholta ya band karta hai, jaise pop-up ya menu ("{b}").', '{A} पेज पर कुछ खोलता या बंद करता है, जैसे पॉप-अप या मेन्यू ("{b}")।'], ['{A} shows that it\'s working, like a "Loading..." label ("{b}").', '{A} dikhata hai ki kaam chal raha hai, jaise "Loading..." ("{b}").', '{A} दिखाता है कि काम चल रहा है, जैसे "Loading..." ("{b}")।'], ['{A} shows or clears an error message ("{b}").', '{A} error message dikhata ya hatata hai ("{b}").', '{A} एरर संदेश दिखाता या हटाता है ("{b}")।'], ['{A} shows that it worked, like a thank-you message ("{b}").', '{A} dikhata hai ki kaam ho gaya, jaise thank-you message ("{b}").', '{A} दिखाता है कि काम हो गया, जैसे धन्यवाद संदेश ("{b}")।'], ['{A} keeps what you typed ("{b}").', '{A} aapka likha hua yaad rakhta hai ("{b}").', '{A} आपका लिखा हुआ याद रखता है ("{b}")।'], ['{A} changes a number shown on the page ("{b}").', '{A} page par dikhne wala number badalta hai ("{b}").', '{A} पेज पर दिखने वाला नंबर बदलता है ("{b}")।'], ['{A} changes the "{b}" list you see on the page.', '{A} page ki "{b}" list badalta hai.', '{A} पेज की "{b}" सूची बदलता है।'], ['{A} changes "{b}", and the page updates to match.', '{A} "{b}" badalta hai, aur page bhi badal jaata hai.', '{A} "{b}" बदलता है, और पेज भी बदल जाता है।'], ['{A} turns "{b}" on or off, and the page updates to match.', '{A} "{b}" ko on ya off karta hai, aur page badal jaata hai.', '{A} "{b}" को चालू या बंद करता है, और पेज बदल जाता है।'],
  ['{A} takes you to another page: {b}', '{A} aapko doosre page par le jaata hai: {b}', '{A} आपको दूसरे पेज पर ले जाता है: {b}'], ['{A} takes you to another page.', '{A} aapko doosre page par le jaata hai.', '{A} आपको दूसरे पेज पर ले जाता है।'], ['It opens another website: {a}', 'Yeh doosri website kholta hai: {a}', 'यह दूसरी वेबसाइट खोलता है: {a}'], ['{A} shows a pop-up message.', '{A} ek pop-up message dikhata hai.', '{A} एक पॉप-अप संदेश दिखाता है।'], ['{A} shows a short message on the screen (a "toast").', '{A} screen par chhota message dikhata hai.', '{A} स्क्रीन पर छोटा संदेश दिखाता है।'],
  ['{A} saves "{b}" in this browser\'s storage.', '{A} "{b}" ko is browser mein save karta hai.', '{A} "{b}" को इस ब्राउज़र में सेव करता है।'], ['{A} reads "{b}" in this browser\'s storage.', '{A} is browser se "{b}" padhta hai.', '{A} इस ब्राउज़र से "{b}" पढ़ता है।'], ['{A} removes "{b}" from this browser\'s storage.', '{A} is browser se "{b}" hata deta hai.', '{A} इस ब्राउज़र से "{b}" हटा देता है।'],
  ['It stops the browser from doing its usual thing (like reloading the page when a form is sent).', 'Yeh browser ko apna aam kaam karne se rokta hai (jaise form bhejne par page reload karna).', 'यह ब्राउज़र को अपना आम काम करने से रोकता है (जैसे फ़ॉर्म भेजने पर पेज रीलोड करना)।'], ['It lets the part of the app around it decide what happens ("{a}").', 'Aage kya hoga, yeh iske bahar wala hissa tay karta hai ("{a}").', 'आगे क्या होगा, यह इसके बाहर वाला हिस्सा तय करता है ("{a}")।'], ['It opens a pop-up window.', 'Yeh ek pop-up kholta hai.', 'यह एक पॉप-अप खोलता है।'], ['It closes a pop-up window.', 'Yeh pop-up band karta hai.', 'यह पॉप-अप बंद करता है।'],
  ['It goes to your server at {a}.', 'Yeh aapke server par jaata hai: {a}.', 'यह आपके सर्वर पर जाता है: {a}।'], ['It goes to {a}.', 'Yeh yahan jaata hai: {a}.', 'यह यहाँ जाता है: {a}।'],
  // risks
  ["You can tap it again while it's still working, so it may run twice (for example, two orders).", 'Kaam chalte hue ise dobara daba sakte hain, toh yeh do baar chal sakta hai (jaise do order).', 'काम चलते हुए इसे दोबारा दबा सकते हैं, तो यह दो बार चल सकता है (जैसे दो ऑर्डर)।'], ['Turning the button off while it works fixes this.', 'Kaam chalte waqt button band kar do, theek ho jaayega.', 'काम चलते समय बटन बंद कर दें, ठीक हो जाएगा।'],
  ['If the server fails, nothing tells the person using your app.', 'Server fail ho toh app use karne wale ko kuch pata nahi chalta.', 'सर्वर फ़ेल हो तो ऐप इस्तेमाल करने वाले को कुछ पता नहीं चलता।'], ['The app may just look stuck.', 'App bas atka hua lagega.', 'ऐप बस अटका हुआ लगेगा।'], ["It doesn't check whether the server said yes, so a failed save can look like it worked.", 'Yeh check nahi karta ki server ne haan kaha ya nahi, toh fail hua save bhi sahi lag sakta hai.', 'यह जाँच नहीं करता कि सर्वर ने हाँ कहा या नहीं, तो फ़ेल हुआ सेव भी सही लग सकता है।'],
  ['A secret key or password seems to be written in this code.', 'Is code mein secret key ya password likha hua lagta hai.', 'इस कोड में गुप्त की या पासवर्ड लिखा हुआ लगता है।'], ['Anyone can see front-end code, so it should live on a server instead.', 'Front-end code koi bhi dekh sakta hai, isliye ise server par rakho.', 'फ़्रंट-एंड कोड कोई भी देख सकता है, इसलिए इसे सर्वर पर रखें।'],
  // what really happened
  ['Your app talked to a server once:', 'Aapke app ne server se ek baar baat ki:', 'आपके ऐप ने सर्वर से एक बार बात की:'], ['Your app talked to a server {a} times:', 'Aapke app ne server se {a} baar baat ki:', 'आपके ऐप ने सर्वर से {a} बार बात की:'], ['The page address changed to {a}.', 'Page ka address {a} ho gaya.', 'पेज का पता {a} हो गया।'], ['Something went wrong: {a}', 'Kuch gadbad hui: {a}', 'कुछ गड़बड़ हुई: {a}'], ['Nothing visible happened in {a} seconds.', '{a} second mein kuch dikhne wala nahi hua.', '{a} सेकंड में कुछ दिखने वाला नहीं हुआ।'],
  // where to start
  ['What should I do next?', 'Ab mujhe kya karna chahiye?', 'अब मुझे क्या करना चाहिए?'],
  ['The three things that matter most, with fix prompts', 'Teen sabse zaroori cheezein, fix prompt ke saath', 'तीन सबसे ज़रूरी चीज़ें, फ़िक्स प्रॉम्प्ट के साथ'],
  ['Something is wrong', 'Kuch gadbad hai', 'कुछ गड़बड़ है'],
  ['Before others use it', 'Doosron ko dene se pehle', 'दूसरों को देने से पहले'],
  ['Make it better', 'Ise aur accha banao', 'इसे और अच्छा बनाएँ'],
  ['Understand it', 'Ise samjho', 'इसे समझें'],
  ['Explain an error', 'Error samjhao', 'एरर समझाएँ'],
  ['Is this package real?', 'Yeh package asli hai?', 'यह पैकेज असली है?'],
  ['What is this file?', 'Yeh file kya hai?', 'यह फ़ाइल क्या है?'],
  ['New here? Try these three', 'Naye ho? Yeh teen try karo', 'नए हैं? ये तीन आज़माएँ'],
  ['Hold Alt (Option on Mac) and click any part of your page.', 'Alt (Mac par Option) dabaye rakho aur page ke kisi bhi hisse par click karo.', 'Alt (Mac पर Option) दबाए रखें और पेज के किसी भी हिस्से पर क्लिक करें।'],
  ['Press "Remember how it works now", then ask your AI for a change.', '"Abhi jaise chalta hai yaad rakho" dabao, phir AI se change maango.', '"अभी जैसे चलता है याद रखें" दबाएँ, फिर AI से बदलाव माँगें।'],
  ['Press "What should I do next?".', '"Ab mujhe kya karna chahiye?" dabao.', '"अब मुझे क्या करना चाहिए?" दबाएँ।'],
  ['Hide this', 'Ise chhupao', 'इसे छिपाएँ'],
  ['Not a problem', 'Koi dikkat nahi', 'कोई दिक्कत नहीं'],
  ['Do these three next', 'Ab yeh teen karo', 'अब ये तीन करें'],
  ['Do these two next', 'Ab yeh do karo', 'अब ये दो करें'],
  ['One thing to do next', 'Ab bas ek cheez karni hai', 'अब बस एक चीज़ करनी है'],
  ['Nothing to do that WhatsThis can see', 'WhatsThis ko kuch karne layak nahi dikha', 'WhatsThis को करने लायक कुछ नहीं दिखा'],
  ['I fixed something. Look again', 'Maine kuch theek kiya. Phir se dekho', 'मैंने कुछ ठीक किया। फिर से देखें'],
  ['Copy all of these as one message', 'Sab ek message mein copy karo', 'सब एक मैसेज में कॉपी करें'],
  ['After these', 'Inke baad', 'इनके बाद'],
  ['Not looked at since your last edit', 'Pichle edit ke baad nahi dekha', 'पिछले एडिट के बाद नहीं देखा'],
  ['Can you delete it?', 'Kya ise hata sakte ho?', 'क्या इसे हटा सकते हैं?'],
  ['Tools for that', 'Iske liye tools', 'इसके लिए टूल'],
  ['In your code', 'Aapke code mein', 'आपके कोड में'],
  // the panel
  ['Before you ask your AI for a change', 'AI se change maangne se pehle', 'AI से बदलाव माँगने से पहले'], ['Ready for your next change', 'Agle change ke liye taiyaar', 'अगले बदलाव के लिए तैयार'], ['Your code changed', 'Aapka code badal gaya', 'आपका कोड बदल गया'],
  ['Let WhatsThis try every button first.', 'Pehle WhatsThis ko har button try karne do.', 'पहले WhatsThis को हर बटन आज़माने दें।'], ['After the change, it tells you what stopped working.', 'Change ke baad yeh batayega ki kya band ho gaya.', 'बदलाव के बाद यह बताएगा कि क्या बंद हो गया।'],
  ['Remember how it works now', 'Abhi jaise chalta hai yaad rakho', 'अभी जैसे चलता है याद रखें'], ['Remember it again', 'Phir se yaad rakho', 'फिर से याद रखें'], ['Remember this version', 'Yeh version yaad rakho', 'यह वर्शन याद रखें'], ['Check anyway', 'Phir bhi check karo', 'फिर भी जाँचें'], ['Check again', 'Phir se check karo', 'फिर से जाँचें'], ['See what broke', 'Dekho kya toota', 'देखें क्या टूटा'], ['Code changed. See what broke?', 'Code badla. Dekhein kya toota?', 'कोड बदला। देखें क्या टूटा?'], ['This is what I wanted', 'Mujhe yahi chahiye tha', 'मुझे यही चाहिए था'], ['Undo the last edit', 'Pichla edit wapas lo', 'पिछला बदलाव वापस लें'], ['Put the edit back', 'Edit wapas daalo', 'बदलाव वापस डालें'], ['Stop', 'Roko', 'रोकें'], ['Back', 'Peeche', 'पीछे'], ['Undo', 'Wapas lo', 'वापस लें'], ['Find', 'Dhundo', 'खोजें'], ['Close', 'Band karo', 'बंद करें'],
  ['Remembered. Now ask your AI for the change you want.', 'Yaad rakh liya. Ab AI se jo change chahiye woh maango.', 'याद रख लिया। अब AI से जो बदलाव चाहिए वह माँगें।'], ['It uses a hidden copy of the page, and what that copy would save, order or delete is never sent.', 'Yeh page ki chhupi hui copy use karta hai. Us copy se kuch bhi save, order ya delete nahi hota.', 'यह पेज की छुपी हुई कॉपी इस्तेमाल करता है। उस कॉपी से कुछ भी सेव, ऑर्डर या डिलीट नहीं होता।'], ['Nothing is saved, ordered or deleted while it does this.', 'Is dauraan kuch bhi save, order ya delete nahi hota.', 'इस दौरान कुछ भी सेव, ऑर्डर या डिलीट नहीं होता।'],
  ['Trying {a} of {b}...', '{b} mein se {a} try kar raha hai...', '{b} में से {a} आज़मा रहा है...'], ['All {a} parts still work the same', 'Saare {a} hisse pehle jaise chal rahe hain', 'सभी {a} हिस्से पहले जैसे चल रहे हैं'], ['{a} things stopped working', '{a} cheezein band ho gayi', '{a} चीज़ें बंद हो गईं'], ['1 thing stopped working', '1 cheez band ho gayi', '1 चीज़ बंद हो गई'], ['Stopped working', 'Band ho gaya', 'बंद हो गया'], ['Changed', 'Badal gaya', 'बदल गया'], ['Nothing happens any more when you use it.', 'Ab ise use karne par kuch nahi hota.', 'अब इसे इस्तेमाल करने पर कुछ नहीं होता।'], ['It is gone from this page.', 'Yeh page se gayab ho gaya.', 'यह पेज से गायब हो गया।'], ['It now causes an error: {a}', 'Ab isse error aata hai: {a}', 'अब इससे एरर आता है: {a}'], ['It now sends {a} instead of {b}.', 'Ab yeh {b} ki jagah {a} bhejta hai.', 'अब यह {b} की जगह {a} भेजता है।'], ['It no longer talks to your server ({a}).', 'Ab yeh server se baat nahi karta ({a}).', 'अब यह सर्वर से बात नहीं करता ({a})।'],
  ['More tools', 'Aur tools', 'और टूल'], ['Language: ', 'Bhasha: ', 'भाषा: '], ["What's on this page?", 'Is page par kya hai?', 'इस पेज पर क्या है?'], ['What did the last edit change?', 'Pichle edit ne kya badla?', 'पिछले बदलाव ने क्या बदला?'], ['What changed?', 'Kya badla?', 'क्या बदला?'], ['Is it ready to launch?', 'Launch ke liye ready hai?', 'लॉन्च के लिए तैयार है?'], ['What if the server fails?', 'Server fail ho jaaye toh?', 'सर्वर फ़ेल हो जाए तो?'], ['Does it fit a phone?', 'Phone par theek dikhta hai?', 'फ़ोन पर ठीक दिखता है?'], ['Can everyone use it?', 'Sab log use kar sakte hain?', 'सब लोग इस्तेमाल कर सकते हैं?'], ['Find something', 'Kuch dhundo', 'कुछ खोजें'], ['Check it before others use it', 'Doosron se pehle khud check karo', 'दूसरों से पहले ख़ुद जाँचें'], ['Understand it', 'Ise samjho', 'इसे समझें'], ['Why does it feel slow?', 'Slow kyun lagta hai?', 'धीमा क्यों लगता है?'], ['How does the shared link look?', 'Share kiya link kaisa dikhta hai?', 'साझा किया लिंक कैसा दिखता है?'], ['How the shared link looks', 'Share kiya link aisa dikhta hai', 'साझा किया लिंक ऐसा दिखता है'], ['Earlier versions', 'Purane versions', 'पुराने वर्शन'], ['Go back to before this', 'Isse pehle wale par jao', 'इससे पहले वाले पर जाएँ'], ['Go back to before this ({a} edits)', 'Isse pehle wale par jao ({a} edits)', 'इससे पहले वाले पर जाएँ ({a} बदलाव)'], ['What does it know about people?', 'Logon ke baare mein kya jaanta hai?', 'लोगों के बारे में क्या जानता है?'], ['What your app knows about people', 'Aapka app logon ke baare mein kya jaanta hai', 'आपका ऐप लोगों के बारे में क्या जानता है'], ['What it asks for', 'Kya poochta hai', 'क्या पूछता है'], ['What it keeps', 'Kya rakhta hai', 'क्या रखता है'], ['Who else gets something', 'Aur kisko milta hai', 'और किसको मिलता है'], ['Words explained', 'Shabdon ka matlab', 'शब्दों का मतलब'], ['Nothing here makes it slow', 'Yahan kuch slow nahi hai', 'यहाँ कुछ धीमा नहीं है'],
  ['Map of your app', 'Aapke app ka map', 'आपके ऐप का नक्शा'], ['What went wrong? ({a})', 'Kya gadbad hui? ({a})', 'क्या गड़बड़ हुई? ({a})'], ['What went wrong', 'Kya gadbad hui', 'क्या गड़बड़ हुई'], ['Something went wrong. See why?', 'Kuch gadbad hui. Dekhein kyun?', 'कुछ गड़बड़ हुई। देखें क्यों?'], ['Where is... the pay button?', 'Kahan hai... pay button?', 'कहाँ है... पे बटन?'],
  ['Do all pages open?', 'Saare page khulte hain?', 'सभी पेज खुलते हैं?'], ['Do the forms cope?', 'Forms sab sambhal lete hain?', 'फ़ॉर्म सब संभाल लेते हैं?'], ['Who can get in?', 'Andar kaun aa sakta hai?', 'अंदर कौन आ सकता है?'], ['What could cost you money?', 'Kis cheez ka bill aa sakta hai?', 'किस चीज़ का बिल आ सकता है?'], ['Settings your app needs', 'Aapke app ko kaunsi settings chahiye', 'आपके ऐप को कौन सी सेटिंग्स चाहिए'], ['Things to try yourself', 'Khud try karne ki cheezein', 'ख़ुद आज़माने की चीज़ें'], ['Health report', 'Health report', 'हेल्थ रिपोर्ट'], ['What can be thrown away?', 'Kya hata sakte hain?', 'क्या हटा सकते हैं?'], ['README and notes for your AI', 'README aur AI ke liye notes', 'README और AI के लिए नोट्स'], ['Ask my AI for a change', 'AI se badlaav karwao', 'AI से बदलाव करवाएँ'], ['What should change?', 'Kya badalna hai?', 'क्या बदलना है?'], ['Copy a message for your AI', 'AI ke liye message copy karo', 'AI के लिए मैसेज कॉपी करें'],
  ['Fix this', 'Ise theek karo', 'इसे ठीक करें'], ['Fix first', 'Pehle yeh theek karo', 'पहले यह ठीक करें'], ['Worth a look', 'Ek baar dekh lo', 'एक बार देख लें'], ['Nice to do', 'Kar lo toh accha', 'कर लें तो अच्छा'], ['Fine', 'Theek hai', 'ठीक है'], ['Error', 'Error', 'एरर'], ['Warning', 'Warning', 'चेतावनी'], ['{a} things to look at', '{a} cheezein dekhne layak', '{a} चीज़ें देखने लायक'], ['1 thing to look at', '1 cheez dekhne layak', '1 चीज़ देखने लायक'], ['It fits a phone', 'Phone par theek dikhta hai', 'फ़ोन पर ठीक दिखता है'], ['Look at it at phone size', 'Phone size mein dekho', 'फ़ोन साइज़ में देखें'], ['Looks ready', 'Ready lagta hai', 'तैयार लगता है'], ['Not yet: {a} things to fix first', 'Abhi nahi: pehle {a} cheezein theek karo', 'अभी नहीं: पहले {a} चीज़ें ठीक करें'], ['Not yet: 1 thing to fix first', 'Abhi nahi: pehle 1 cheez theek karo', 'अभी नहीं: पहले 1 चीज़ ठीक करें'], ['Almost: {a} things to look at', 'Bas thoda aur: {a} cheezein dekh lo', 'बस थोड़ा और: {a} चीज़ें देख लें'], ['Show me', 'Dikhao', 'दिखाएँ'], ['{a}, line {b}', '{a}, line {b}', '{a}, लाइन {b}'],
  ['What helps: {A}', 'Kya karein: {A}', 'क्या करें: {A}'],
  // server trouble
  ['When the server has an error, {A}', 'Server mein error aaye toh {A}', 'सर्वर में एरर आए तो {A}'], ['When the server is slow, {A}', 'Server slow ho toh {A}', 'सर्वर धीमा हो तो {A}'], ['When the server sends nothing back, {A}', 'Server khaali jawaab de toh {A}', 'सर्वर खाली जवाब दे तो {A}'], ['When the server says you are logged out, {A}', 'Server bole ki aap logged out ho toh {A}', 'सर्वर कहे कि आप लॉग आउट हैं तो {A}'],
  ['the whole page goes blank.', 'poora page khaali ho jaata hai.', 'पूरा पेज खाली हो जाता है।'], ["nothing tells the person that it didn't work.", 'user ko pata hi nahi chalta ki kaam nahi hua.', 'यूज़र को पता ही नहीं चलता कि काम नहीं हुआ।'], ['nothing breaks.', 'kuch nahi toot-ta.', 'कुछ नहीं टूटता।'], ['the page stays the same.', 'page waisa hi rehta hai.', 'पेज वैसा ही रहता है।'], ['it says "{a}".', 'yeh dikhta hai: "{a}".', 'यह दिखता है: "{a}"।'], ['it says "{a}" while it waits.', 'intezaar mein yeh dikhta hai: "{a}".', 'इंतज़ार में यह दिखता है: "{a}"।'], ['it stays on "{a}" forever.', '"{a}" par hi atka rehta hai.', '"{a}" पर ही अटका रहता है।'], ['it still shows "{a}", as if it had worked.', 'phir bhi "{a}" dikhta hai, jaise kaam ho gaya ho.', 'फिर भी "{a}" दिखता है, जैसे काम हो गया हो।'], ['nothing shows that it is working.', 'kuch nahi dikhta ki kaam chal raha hai.', 'कुछ नहीं दिखता कि काम चल रहा है।'], ['People may think it is broken.', 'Log sochenge ki yeh kharab hai.', 'लोग सोचेंगे कि यह ख़राब है।'], ['it can be pressed again while it waits, so it runs twice.', 'intezaar mein ise dobara daba sakte hain, toh yeh do baar chalta hai.', 'इंतज़ार में इसे दोबारा दबा सकते हैं, तो यह दो बार चलता है।'], ['"{a}" is missing and nothing says why.', '"{a}" gayab hai aur koi wajah nahi batata.', '"{a}" गायब है और कोई वजह नहीं बताता।'],
  ['"{a}" turns into "{b}" and nothing says why.', '"{a}" badal kar "{b}" ho jaata hai aur koi wajah nahi batata.', '"{a}" बदलकर "{b}" हो जाता है और कोई वजह नहीं बताता।'],
  // edit in place
  ['Change the words or the look', 'Shabd ya look badlo', 'शब्द या लुक बदलें'], ['Words', 'Shabd', 'शब्द'], ['Text size', 'Text ka size', 'टेक्स्ट का साइज़'], ['Thickness', 'Motai', 'मोटाई'], ['Text color', 'Text ka rang', 'टेक्स्ट का रंग'], ['Background', 'Peeche ka rang', 'पीछे का रंग'], ['Corners', 'Kone', 'कोने'], ['Space inside', 'Andar ki jagah', 'अंदर की जगह'], ['Text position', 'Text ki jagah', 'टेक्स्ट की जगह'], ['Save it in my code', 'Mere code mein save karo', 'मेरे कोड में सेव करें'], ['Saved in {a}, line {b}.', '{a}, line {b} mein save ho gaya.', '{a}, लाइन {b} में सेव हो गया।'], ['Undone. Your code is as it was.', 'Wapas le liya. Code pehle jaisa hai.', 'वापस ले लिया। कोड पहले जैसा है।'], ['Nothing is different yet.', 'Abhi kuch badla nahi hai.', 'अभी कुछ बदला नहीं है।'],
  // common crashes
  ["Your code used something that isn't there yet", 'Code ne aisi cheez use ki jo abhi hai hi nahi', 'कोड ने ऐसी चीज़ इस्तेमाल की जो अभी है ही नहीं'], ['Your code expected a list, but got something else', 'Code ko list chahiye thi, kuch aur mila', 'कोड को सूची चाहिए थी, कुछ और मिला'], ["Your code uses a name that doesn't exist", 'Code aisa naam use karta hai jo hai hi nahi', 'कोड ऐसा नाम इस्तेमाल करता है जो है ही नहीं'], ["Your app couldn't reach a server", 'App server tak nahi pahunch paya', 'ऐप सर्वर तक नहीं पहुँच पाया'], ['The server sent a web page instead of data', 'Server ne data ki jagah web page bhej diya', 'सर्वर ने डेटा की जगह वेब पेज भेज दिया'], ['There is a typo in the code', 'Code mein typo hai', 'कोड में टाइपो है'], ['This part keeps redrawing itself forever', 'Yeh hissa baar baar khud ko banata rehta hai', 'यह हिस्सा बार-बार ख़ुद को बनाता रहता है'],
  ['WhatsThis is on: hold Alt (Option on Mac) and click anything to learn what it is.', 'WhatsThis chalu hai: Alt (Mac par Option) daba kar kisi bhi cheez par click karo.', 'WhatsThis चालू है: Alt (Mac पर Option) दबाकर किसी भी चीज़ पर क्लिक करें।'],
  ['This page has {a} things you can use', 'Is page par {a} cheezein use kar sakte ho', 'इस पेज पर {a} चीज़ें इस्तेमाल कर सकते हैं'], ['Nothing runs when you use it.', 'Ise use karne par kuch nahi chalta.', 'इसे इस्तेमाल करने पर कुछ नहीं चलता।'],
]

interface Rule { re: RegExp; to: Record<Exclude<Lang, 'en'>, string>; names: string[] }
const exact = new Map<string, Rule['to']>()
const rules: Rule[] = []
for (const [en, hinglish, hi] of P) {
  const names = [...en.matchAll(/\{(\w)\}/g)].map((m) => m[1])
  if (!names.length) { exact.set(en, { hinglish, hi }); continue }
  const re = new RegExp('^' + en.split(/\{\w\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)') + '$')
  rules.push({ re, to: { hinglish, hi }, names })
}

export function translate(text: string, lang: string): string {
  if (lang !== 'hi' && lang !== 'hinglish') return text
  const one = (t: string, depth = 0): string | null => {
    const hit = exact.get(t)
    if (hit) return hit[lang]
    // "A button that says ..." at the start of a line.
    const small = t[0]?.toLowerCase() + t.slice(1)
    if (small !== t && exact.has(small)) { const s = exact.get(small)![lang]; return s[0].toUpperCase() + s.slice(1) }
    for (const r of rules) {
      const m = r.re.exec(t) ?? (/^An? /.test(t) ? r.re.exec(small) : null)
      if (!m) continue
      let ok = true
      const parts = Object.fromEntries(r.names.map((n, i) => {
        if (n >= 'a') return [n, m[i + 1]]
        const inner = depth < 3 ? sentences(m[i + 1], depth + 1) : null
        if (inner === null) ok = false
        return [n, inner ?? m[i + 1]]
      }))
      if (ok) return r.to[lang].replace(/\{(\w)\}/g, (_x, n) => parts[n])
    }
    return null
  }
  const sentences = (t: string, depth: number): string | null => {
    const whole = one(t, depth)
    if (whole !== null) return whole
    const list = t.split(/(?<=[.?!])\s+/)
    if (list.length < 2) return null
    const done = list.map((s) => one(s, depth))
    return done.some((s) => s !== null) ? done.map((s, i) => s ?? list[i]).join(' ') : null
  }
  const lead = /^\s*/.exec(text)![0]
  const body = text.trim()
  if (!body) return text
  if (exact.has(text)) return exact.get(text)![lang]
  const out = sentences(body, 0)
  return out === null ? text : lead + out + /\s*$/.exec(text)![0]
}

const KEY = 'whats-this:lang'
const heard = new Set<() => void>()
export function getLang(): Lang {
  try { const l = localStorage.getItem(KEY); return l === 'hi' || l === 'hinglish' ? l : 'en' } catch { return 'en' }
}
export function setLang(l: string): void {
  try { localStorage.setItem(KEY, l) } catch { /* private mode */ }
  heard.forEach((f) => f())
}

const KEEP = 'style, script, .codebox, textarea, option, .keep'

/** Keeps everything inside WhatsThis's own windows in the chosen language. Your app is never touched. */
export function translateTree(root: ShadowRoot): () => void {
  const english = new WeakMap<Node, { en: string; now: string }>()
  const text = (n: Text) => {
    if (n.parentElement?.closest(KEEP)) return
    const known = english.get(n)
    // Someone wrote new words into it: those are the English ones now.
    const en = known && known.now === n.data ? known.en : n.data
    const now = translate(en, getLang())
    english.set(n, { en, now })
    if (now !== n.data) n.data = now
  }
  const hints = (e: Element) => {
    if (!(e instanceof HTMLInputElement) || !e.placeholder) return
    const known = english.get(e)
    const en = known && known.now === e.placeholder ? known.en : e.placeholder
    const now = translate(en, getLang())
    english.set(e, { en, now })
    if (now !== e.placeholder) e.placeholder = now
  }
  const walk = (n: Node) => {
    if (n.nodeType === 3) return text(n as Text)
    if (n.nodeType === 1) { if ((n as Element).matches(KEEP)) return; hints(n as Element) }
    n.childNodes.forEach(walk)
  }
  const observer = new MutationObserver((list) => {
    if (getLang() === 'en') return
    for (const m of list) { if (m.type === 'characterData') text(m.target as Text); else m.addedNodes.forEach(walk) }
  })
  observer.observe(root, { subtree: true, childList: true, characterData: true })
  const again = () => walk(root)
  heard.add(again)
  if (getLang() !== 'en') again()
  return () => { observer.disconnect(); heard.delete(again) }
}
