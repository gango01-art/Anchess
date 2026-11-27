import swords from 'lucide-static/icons/swords.svg?raw'
import flame from 'lucide-static/icons/flame.svg?raw'
import anchor from 'lucide-static/icons/anchor.svg?raw'
import dice from 'lucide-static/icons/dices.svg?raw'
import book from 'lucide-static/icons/book-open.svg?raw'
import reset from 'lucide-static/icons/rotate-ccw.svg?raw'
import zap from 'lucide-static/icons/zap.svg?raw'
import sparkles from 'lucide-static/icons/sparkles.svg?raw'
import play from 'lucide-static/icons/play.svg?raw'
import x from 'lucide-static/icons/x.svg?raw'
import scroll from 'lucide-static/icons/scroll-text.svg?raw'
import flag from 'lucide-static/icons/flag.svg?raw'

const icons = { swords, flame, anchor, dice, book, reset, zap, sparkles, play, x, scroll, flag }
export const icon = (name) => icons[name].replace('<svg', '<svg aria-hidden="true" focusable="false"')
