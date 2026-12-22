export type MoodId = 'idle' | 'thinking' | 'alert' | 'happy' | 'error'

export interface MoodInfo {
  image: string
  trigger: string
  title: string
  desc: string
  indicator: string
  pillText: string
}

export const MOOD_ORDER: readonly MoodId[] = ['idle', 'thinking', 'alert', 'happy', 'error']

export const MOOD_DATA: Record<MoodId, MoodInfo> = {
  idle: {
    image: './assets/mascots/idle.png',
    trigger: 'Поле пустое или пауза',
    title: 'Ждёт ввода',
    desc: 'После паузы проверка ждёт продолжения ввода. В пустом поле значок может скрыться',
    indicator: '•',
    pillText: 'Готова',
  },
  thinking: {
    image: './assets/mascots/analyzing.png',
    trigger: 'Анализ',
    title: 'Проверяет текст',
    desc: 'Пока свинка в очках, можно продолжать писать. Когда проверка закончится, рядом появится число замечаний или зелёная галочка',
    indicator: '...',
    pillText: 'Проверяю',
  },
  alert: {
    image: './assets/mascots/found.png',
    trigger: 'Найдены ошибки или правки',
    title: 'Есть замечания',
    desc: 'Нажмите на счётчик, чтобы посмотреть все замечания. Выберите одно из них, и расширение покажет его в тексте',
    indicator: '6',
    pillText: '6 замечаний',
  },
  happy: {
    image: './assets/mascots/clean.png',
    trigger: 'Проверка завершена',
    title: 'Замечаний нет',
    desc: 'Зелёная галочка значит, что включённые проверки не нашли ошибок',
    indicator: '✓',
    pillText: 'Текст чист',
  },
  error: {
    image: './assets/mascots/error.png',
    trigger: 'Провайдер ИИ недоступен',
    title: 'Нет связи с ИИ',
    desc: 'Офлайн-проверка продолжает работать. Если вы настроили запасную модель, можно переключиться на неё',
    indicator: '!',
    pillText: 'Нет связи с ИИ',
  },
}
