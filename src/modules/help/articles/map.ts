import type { HelpArticle } from "../engine/article";

/** Register > Map and the phone's "Lifts near me" (ADR-071). */
export const map: HelpArticle = {
  id: "map",
  section: "register",
  routes: ["/register/map", "/m/map"],
  permissions: ["register.map.read"],
  related: ["elevators", "clients", "elevator-board", "phone"],
  screenshots: ["map", "list", "nearby"],
  guides: [
    {
      id: "find-missing-pins",
      howTo: 3,
      permissions: ["register.location.write"],
      steps: [
        { textStep: 1, page: "/register/map", target: "map.missing" },
        { textStep: 1, page: "/register/map", target: "map.missing-yes" },
      ],
    },
    {
      id: "move-pin",
      howTo: 1,
      permissions: ["register.location.write"],
      steps: [
        { textStep: 0, page: "/register/map", target: "map.list" },
        { textStep: 1, page: "/register/map", target: "map.move" },
        { textStep: 2, page: "/register/map", target: "location.save" },
      ],
    },
    {
      id: "check-pin",
      howTo: 2,
      permissions: ["register.location.write"],
      steps: [
        { textStep: 1, page: "/register/map", target: "map.list" },
        { textStep: 2, page: "/register/map", target: "map.checked" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Карта",
      captions: [
        "Карта лифтов: поиск и фильтры сверху, легенда и выбранное здание справа.",
        "Список зданий под картой: те же здания, что и на карте после фильтров.",
        "«Лифты рядом» на телефоне: карта вокруг вас и кнопка «Найти меня».",
      ],
      purpose:
        "Все здания с лифтами на одной карте. Цвет метки сразу показывает, работают ли лифты здания, стоит ли сегодня какой-то из них и проверил ли кто-нибудь место метки. На телефоне то же окно показывает ближайшие к вам здания.",
      access: [
        "Карту видят все сотрудники.",
        "Отмечать метку как проверенную, перемещать её и запускать «Найти недостающие метки» могут Руководитель Обслуживания, Техник, Монтаж, Администратор и Главный Администратор.",
        "Переключатель «Только мои лифты» появляется, только если за вами закреплены лифты.",
      ],
      screen: [
        {
          label: "Поиск по адресу, клиенту или лифту",
          text: "Ищет по адресу, населённому пункту, названию клиента и коду лифта. Можно писать без диакритики.",
        },
        {
          label: "Цвет метки",
          text: "Все метки, Работает, Остановлен или Не проверена. Оставляет на карте и в списке только здания этого цвета.",
        },
        {
          label: "Населённый пункт",
          text: "Оставляет здания одного города или села, и карта приближается к ним.",
        },
        {
          label: "Карта лифтов",
          text: "Каждая метка — здание. Нажмите на метку, чтобы выбрать здание. Карту можно двигать и приближать.",
        },
        {
          label: "Легенда",
          text: "Что значит каждый цвет и сколько зданий каждого цвета.",
        },
        {
          label: "Карточка здания",
          text: "Адрес, Проверена или Не проверена, откуда взялась метка (например, «Найдено по адресу»), ссылка на клиента и лифты здания со ссылками на их карточки. Кнопки «Отметить как проверенную» и «Переместить метку» видны тем, кто может менять метки. Пока здание не выбрано, здесь подсказка.",
        },
        {
          label: "Показано N зданий",
          text: "Список зданий под картой, с теми же фильтрами. Нажмите на здание, чтобы выбрать его на карте.",
        },
        {
          label: "Лифты рядом (телефон)",
          text: "На телефоне карта вокруг вас, а под ней «Ближайшие здания»: десять ближайших зданий с расстоянием. Нажмите на здание, чтобы открыть его лифт.",
        },
        {
          label: "Найти меня",
          text: "Снова определяет, где вы, и двигает карту к вам. Местоположение определяется и само, когда окно открывается, и остаётся на телефоне.",
        },
      ],
      howTo: [
        {
          title: "Как найти здание на карте",
          steps: [
            "Напишите в поиске адрес, клиента или код лифта, или выберите населённый пункт.",
            "Нажмите на метку или на здание в списке под картой.",
            "В карточке здания справа нажмите на клиента или на код лифта, чтобы открыть его.",
          ],
        },
        {
          title: "Как исправить место метки",
          steps: [
            "Выберите здание.",
            "Нажмите «Переместить метку».",
            "Нажмите на карту или перетащите метку ко входу в здание и нажмите «Сохранить метку».",
          ],
        },
        {
          title: "Как подтвердить серую метку",
          steps: [
            "Выберите «Не проверена» в фильтре «Цвет метки».",
            "Выберите здание и убедитесь, что метка стоит на нужном доме.",
            "Нажмите «Отметить как проверенную»: метка станет синей (или красной, если лифт стоит).",
          ],
        },
        {
          title: "Как найти здания без метки",
          steps: [
            "Над картой написано, у скольких зданий ещё нет метки.",
            "Нажмите «Найти недостающие метки» и затем «Начать поиск».",
            "Адреса ищутся в OpenStreetMap по одному в секунду; найденные метки появляются серыми, пока их кто-нибудь не проверит.",
          ],
        },
      ],
      statuses: [
        {
          label: "Работает (синяя)",
          text: "Метка проверена, и все лифты здания сегодня работают.",
        },
        {
          label: "Остановлен (красная)",
          text: "Хотя бы один лифт здания сегодня стоит по Панели Лифтов.",
        },
        {
          label: "Не проверена (серая)",
          text: "Метку поставил поиск по адресу или файл импорта, а человек её ещё не проверил.",
        },
      ],
      mistakes: [
        {
          problem: "Здания нет на карте.",
          fix: "У здания ещё нет местоположения. Нажмите «Найти недостающие метки» или задайте место на странице лифта или с телефона на объекте.",
        },
        {
          problem: "На телефоне нет ближайших зданий.",
          fix: "Телефону не разрешено определять местоположение. Разрешите геолокацию для Telegram или браузера и нажмите «Найти меня».",
        },
      ],
    },
    ro: {
      title: "Hartă",
      captions: [
        "Harta ascensoarelor: căutarea și filtrele sus, legenda și clădirea aleasă în dreapta.",
        "Lista clădirilor sub hartă: aceleași clădiri ca pe hartă, după filtre.",
        "„Ascensoare în apropiere” pe telefon: harta din jurul dvs. și butonul „Găsește-mă”.",
      ],
      purpose:
        "Toate clădirile cu ascensoare pe o singură hartă. Culoarea pinului arată imediat dacă ascensoarele clădirii funcționează, dacă unul stă azi și dacă cineva a verificat locul pinului. Pe telefon aceeași fereastră arată clădirile cele mai apropiate de dvs.",
      access: [
        "Harta o văd toți angajații.",
        "Șef Deservire, Tehnician, Montaj, Administrator și Administrator Global pot marca un pin ca verificat, îl pot muta și pot porni „Găsește pinii lipsă”.",
        "Comutatorul „Doar ascensoarele mele” apare doar dacă aveți ascensoare atribuite.",
      ],
      screen: [
        {
          label: "Căutați adresa, clientul sau ascensorul",
          text: "Caută după adresă, localitate, denumirea clientului și codul ascensorului. Se poate scrie și fără diacritice.",
        },
        {
          label: "Culoarea pinului",
          text: "Toți pinii, Funcționează, Oprit sau Neverificat. Lasă pe hartă și în listă doar clădirile de această culoare.",
        },
        {
          label: "Localitate",
          text: "Lasă clădirile unui oraș sau sat, iar harta se apropie de ele.",
        },
        {
          label: "Harta ascensoarelor",
          text: "Fiecare pin e o clădire. Apăsați pe pin pentru a alege clădirea. Harta se poate muta și mări.",
        },
        {
          label: "Legendă",
          text: "Ce înseamnă fiecare culoare și câte clădiri are fiecare culoare.",
        },
        {
          label: "Fișa clădirii",
          text: "Adresa, Verificat sau Neverificat, de unde vine pinul (de exemplu „Găsit după adresă”), linkul spre client și ascensoarele clădirii cu linkuri spre fișele lor. Butoanele „Marchează verificat” și „Mută pinul” le văd cei care pot schimba pinii. Până alegeți o clădire, aici e un îndemn.",
        },
        {
          label: "N clădiri afișate",
          text: "Lista clădirilor de sub hartă, cu aceleași filtre. Apăsați pe o clădire pentru a o alege pe hartă.",
        },
        {
          label: "Ascensoare în apropiere (telefon)",
          text: "Pe telefon, harta din jurul dvs., iar sub ea „Cele mai apropiate clădiri”: zece clădiri cu distanța până la ele. Apăsați pe clădire pentru a deschide ascensorul ei.",
        },
        {
          label: "Găsește-mă",
          text: "Determină din nou unde sunteți și mută harta la dvs. Locația se determină și singură la deschiderea ferestrei și rămâne pe telefon.",
        },
      ],
      howTo: [
        {
          title: "Cum găsiți o clădire pe hartă",
          steps: [
            "Scrieți în căutare adresa, clientul sau codul ascensorului, ori alegeți localitatea.",
            "Apăsați pe pin sau pe clădirea din lista de sub hartă.",
            "În fișa clădirii din dreapta apăsați pe client sau pe codul ascensorului pentru a-l deschide.",
          ],
        },
        {
          title: "Cum corectați locul pinului",
          steps: [
            "Alegeți clădirea.",
            "Apăsați „Mută pinul”.",
            "Faceți clic pe hartă sau trageți pinul la intrarea clădirii și apăsați „Salvează pinul”.",
          ],
        },
        {
          title: "Cum confirmați un pin gri",
          steps: [
            "Alegeți „Neverificat” în filtrul „Culoarea pinului”.",
            "Alegeți clădirea și verificați că pinul stă pe casa potrivită.",
            "Apăsați „Marchează verificat”: pinul devine albastru (sau roșu, dacă un ascensor stă).",
          ],
        },
        {
          title: "Cum găsiți clădirile fără pin",
          steps: [
            "Deasupra hărții scrie câte clădiri nu au încă pin.",
            "Apăsați „Găsește pinii lipsă”, apoi „Pornește căutarea”.",
            "Adresele se caută în OpenStreetMap, câte una pe secundă; pinii găsiți apar gri până îi verifică cineva.",
          ],
        },
      ],
      statuses: [
        {
          label: "Funcționează (albastru)",
          text: "Pinul e verificat și toate ascensoarele clădirii funcționează azi.",
        },
        {
          label: "Oprit (roșu)",
          text: "Cel puțin un ascensor al clădirii stă azi, după Panoul Ascensoarelor.",
        },
        {
          label: "Neverificat (gri)",
          text: "Pinul l-a pus căutarea după adresă sau fișierul de import, iar un om nu l-a verificat încă.",
        },
      ],
      mistakes: [
        {
          problem: "Clădirea nu e pe hartă.",
          fix: "Clădirea nu are încă locație. Apăsați „Găsește pinii lipsă” sau setați locul pe pagina ascensorului ori de pe telefon, la fața locului.",
        },
        {
          problem: "Pe telefon nu apar clădirile apropiate.",
          fix: "Telefonul nu are voie să determine locația. Permiteți locația pentru Telegram sau browser și apăsați „Găsește-mă”.",
        },
      ],
    },
    en: {
      title: "Map",
      captions: [
        "The elevator map: search and filters at the top, the legend and the chosen building on the right.",
        "The building list under the map: the same buildings as on the map, after the filters.",
        "Lifts near me on the phone: the map around you and the Find me button.",
      ],
      purpose:
        "Every building with elevators on one map. A pin's colour shows at once whether the building's elevators run, whether one is stopped today, and whether anyone has checked where the pin stands. On the phone the same window shows the buildings closest to you.",
      access: [
        "Every staff member sees the map.",
        "The Head Of Servicing, Technician, Installation, Administrator and Global Admin may mark a pin checked, move it and start “Find missing pins”.",
        "The “Only my lifts” switch appears only when elevators are assigned to you.",
      ],
      screen: [
        {
          label: "Search address, client or lift",
          text: "Finds an address, a locality, a client's name or an elevator code. Diacritics are optional.",
        },
        {
          label: "Pin colour",
          text: "All pins, Working, Stopped or Not checked. Keeps only the buildings of that colour on the map and in the list.",
        },
        {
          label: "Locality",
          text: "Keeps the buildings of one town or village, and the map zooms to them.",
        },
        {
          label: "Map of elevators",
          text: "Each pin is a building. Click a pin to choose the building. You can pan and zoom the map.",
        },
        {
          label: "Legend",
          text: "What each colour means and how many buildings have it.",
        },
        {
          label: "Building card",
          text: "The address, Checked or Not checked, where the pin came from (for example “Found by address”), a link to the client, and the building's elevators with links to their pages. “Mark checked” and “Move pin” show for those who may change pins. Until you choose a building, a hint stands here.",
        },
        {
          label: "N buildings shown",
          text: "The list of buildings under the map, with the same filters. Click a building to choose it on the map.",
        },
        {
          label: "Lifts near me (phone)",
          text: "On the phone, the map around you, and under it “Nearest buildings”: the ten closest buildings with their distance. Tap a building to open its elevator.",
        },
        {
          label: "Find me",
          text: "Finds where you are again and moves the map to you. Your position is also read when the window opens, and it stays on the phone.",
        },
      ],
      howTo: [
        {
          title: "How to find a building on the map",
          steps: [
            "Type an address, a client or an elevator code in the search, or pick a locality.",
            "Click a pin or the building in the list under the map.",
            "In the building card on the right, click the client or an elevator code to open it.",
          ],
        },
        {
          title: "How to correct where a pin stands",
          steps: [
            "Choose the building.",
            "Click “Move pin”.",
            "Click the map or drag the pin onto the building's entrance, then click “Save pin”.",
          ],
        },
        {
          title: "How to confirm a grey pin",
          steps: [
            "Pick “Not checked” in the “Pin colour” filter.",
            "Choose the building and make sure the pin stands on the right house.",
            "Click “Mark checked”: the pin turns blue (or red, if an elevator is stopped).",
          ],
        },
        {
          title: "How to find buildings that have no pin",
          steps: [
            "Above the map you see how many buildings have no pin yet.",
            "Click “Find missing pins”, then “Start lookup”.",
            "The addresses are looked up on OpenStreetMap, one a second; the pins found show grey until someone checks them.",
          ],
        },
      ],
      statuses: [
        {
          label: "Working (blue)",
          text: "The pin is checked and every elevator of the building runs today.",
        },
        {
          label: "Stopped (red)",
          text: "At least one elevator of the building is stopped today, per the Elevator Board.",
        },
        {
          label: "Not checked (grey)",
          text: "The address lookup or the import file placed the pin, and no person has checked it yet.",
        },
      ],
      mistakes: [
        {
          problem: "A building is missing from the map.",
          fix: "The building has no location yet. Click “Find missing pins”, or set it on the elevator's page or from a phone on site.",
        },
        {
          problem: "The phone shows no nearby buildings.",
          fix: "The phone may not share its location. Allow location for Telegram or the browser, then tap “Find me”.",
        },
      ],
    },
  },
};
