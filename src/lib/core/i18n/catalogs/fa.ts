// Persian (Farsi) message catalog. Every key must exist with the same
// {placeholders} as en.ts (placeholder names stay Latin).

import type { MessageKey } from './en.ts';

const fa = {
	// IR / document
	'diag.IR_SCHEMA': 'سند صحنه در مسیر {path} با طرح‌وارهٔ صحنه مطابقت ندارد.',
	'diag.IR_VERSION_UNSUPPORTED':
		'نسخهٔ قالب صحنه {version} پشتیبانی نمی‌شود. بیشینهٔ نسخهٔ پشتیبانی‌شده {max} است.',
	'diag.IR_ID_DUPLICATE': 'شناسهٔ «{id}» بیش از یک بار استفاده شده است.',
	'diag.IR_ID_INVALID':
		'شناسهٔ «{id}» معتبر نیست. با حرف کوچک انگلیسی شروع کنید و فقط از حرف، رقم، زیرخط یا خط تیره استفاده کنید.',
	'diag.IR_REF_MISSING': 'ارجاع «{id}» پیدا نشد.',
	'diag.IR_TREE_CYCLE': 'گرهٔ «{id}» خودش را در بر می‌گیرد.',
	'diag.IR_FIELD_REQUIRED': 'فیلد {path} الزامی است.',

	// Modules and node types
	'diag.MODULE_MISSING': 'ماژول «{module}» لازم است اما ثبت نشده است.',
	'diag.MODULE_VERSION':
		'ماژول «{module}» نسخهٔ {required} را می‌خواهد، اما نسخهٔ {installed} نصب است.',
	'diag.MODULE_CONFLICT': 'ماژول «{module}» در {name} با «{other}» تداخل دارد.',
	'diag.MODULE_CYCLE': 'چرخهٔ وابستگی ماژول‌ها: {cycle}.',
	'diag.NODE_TYPE_UNKNOWN':
		'نوع گرهٔ «{type}» در دسترس نیست. آیا «{suggestion}» را می‌خواهید؟',
	'diag.NODE_TYPE_UNKNOWN_PROP':
		'گرهٔ «{id}» از نوع «{type}» ویژگی {path} را نمی‌پذیرد.',
	'diag.NODE_CONTAINER_INVALID':
		'گرهٔ «{id}» از نوع «{type}» نمی‌تواند فرزند داشته باشد.',

	// Expressions
	'diag.EXPR_SYNTAX': 'خطای نحوی عبارت در جایگاه {position}: {detail}',
	'diag.EXPR_TYPE':
		'عبارت در {path} مقدار {actual} برمی‌گرداند، اما {expected} لازم است.',
	'diag.EXPR_LIMIT': 'عبارت در {path} از حد {limit} بیشتر است.',
	'diag.EXPR_UNKNOWN_FUNCTION': 'تابع «{name}» شناخته‌شده نیست.',
	'diag.EXPR_UNKNOWN_REF': 'ارجاع «{name}» در عبارت شناخته‌شده نیست.',
	'diag.EXPR_CYCLE': 'عبارت‌ها یک چرخه می‌سازند: {cycle}.',
	'diag.EXPR_DOMAIN': 'تابع «{name}» مقداری بیرون از دامنهٔ خود گرفت.',

	// Text and math
	'diag.TEXT_FONT_NOT_LOADED': 'قلم «{font}» بارگذاری نشده است.',
	'diag.TEXT_GLYPH_MISSING':
		'قلم «{font}» برای نویسهٔ «{char}» در جایگاه {index} گلیف ندارد.',
	'diag.TEXT_LOCALE_FALLBACK':
		'متن نسخهٔ «{locale}» را ندارد. از «{fallback}» استفاده می‌شود.',
	'diag.TEXT_OVERFLOW': 'متن در {path} از کادر خود پهن‌تر است (پهنا {width}).',
	'diag.TEXT_DIR_LANG_MISMATCH':
		'جهت متن «{dir}» با زبان «{lang}» هم‌خوان نیست.',
	'diag.MATH_PARSE': 'متن ریاضی تجزیه نشد: {detail}',
	'diag.MATH_UNSUPPORTED_CONSTRUCT': 'پشتیبان ریاضی از {construct} پشتیبانی نمی‌کند.',
	'diag.MATH_BACKEND_UNAVAILABLE': 'پشتیبان ریاضی «{backend}» در دسترس نیست.',

	// Animation
	'diag.ANIM_TARGET_MISSING':
		'انیمیشن «{id}» به «{target}» اشاره می‌کند که وجود ندارد.',
	'diag.ANIM_TARGET_INVALID':
		'انیمیشن «{id}» نمی‌تواند هدف «{target}» از نوع «{type}» باشد.',
	'diag.ANIM_PROPERTY_UNKNOWN':
		'گرهٔ «{target}» ویژگی متحرک‌شدنی {property} ندارد.',
	'diag.ANIM_PROPERTY_WRITE_CONFLICT':
		'انیمیشن‌های «{a}» و «{b}» هم‌زمان ویژگی {property} گرهٔ «{target}» را تغییر می‌دهند.',
	'diag.ANIM_BAD_RANGE':
		'بازهٔ زمانی انیمیشن «{id}» نامعتبر است (شروع {start}، مدت {duration}).',
	'diag.ANIM_GROUP_CYCLE': 'گروه انیمیشن «{id}» خودش را در بر می‌گیرد.',
	'diag.ANIM_MORPH_INCOMPATIBLE':
		'هدف تبدیل شکلی برای «{id}» با هندسهٔ مبدأ هم‌خوان نیست.',

	// Simulation and interaction
	'diag.SIM_TYPE_UNKNOWN': 'نوع شبیه‌سازی «{type}» در دسترس نیست.',
	'diag.SIM_PARAM_INVALID':
		'شبیه‌سازی «{id}» برای پارامتر «{name}» مقدار نامعتبر دارد.',
	'diag.SIM_BUDGET_EXCEEDED': 'شبیه‌سازی «{id}» به حد گام {limit} رسید.',
	'diag.SIM_OUTPUT_UNKNOWN': 'شبیه‌سازی «{id}» خروجی {path} ندارد.',
	'diag.INT_PARAM_UNKNOWN':
		'تعامل «{id}» از پارامتر ناشناختهٔ «{name}» استفاده می‌کند.',
	'diag.INT_PARAM_RANGE': 'مقدار پیش‌فرض پارامتر «{name}» بیرون از بازهٔ آن است.',
	'diag.INT_PARAM_TYPE':
		'تعامل «{id}» ({control}) به پارامتر «{name}» از نوع {type} نیاز دارد؛ نوع یافت‌شده {actual} است.',
	'diag.INT_TARGET_MISSING':
		'تعامل «{id}» به «{target}» اشاره می‌کند که وجود ندارد.',

	// Geometry
	'diag.GEOM_DEGENERATE': 'هندسهٔ «{id}» در {path} تباهیده است.',
	'diag.GEOM_SELF_INTERSECTION':
		'هندسهٔ «{id}» خودش را قطع می‌کند؛ نتیجه ممکن است نادرست باشد.',
	'diag.GEOM_SAMPLE_JUMP':
		'منحنی «{id}» نزدیک x = {x} جهش دارد. آن را بشکنید یا بازه را کم کنید.',
	'diag.GEOM_REF_MISSING': 'تعریف هندسهٔ «{id}» پیدا نشد.',

	// Patch engine
	'diag.PATCH_BASE_REVISION_STALE':
		'وصله نسخهٔ {expected} را انتظار دارد، اما صحنه در نسخهٔ {actual} است.',
	'diag.PATCH_OP_INVALID': 'عملیات وصلهٔ {index} نامعتبر است: {detail}',
	'diag.PATCH_TARGET_MISSING':
		'عملیات وصلهٔ {index} به «{id}» اشاره می‌کند که وجود ندارد.',
	'diag.PATCH_LIMIT_EXCEEDED': 'وصله {count} عملیات دارد؛ حد {limit} است.',
	'diag.PATCH_CASCADE_REMOVED': 'حذف «{id}» این موارد را هم حذف کرد: {items}.',

	// Limits, presentation, camera
	'diag.LIMIT_NODES': 'صحنه {count} گره دارد؛ حد {limit} است.',
	'diag.LIMIT_GLYPHS': 'صحنه {count} گلیف دارد؛ حد {limit} است.',
	'diag.LIMIT_TRIANGLES': 'صحنه {count} مثلث لازم دارد؛ حد {limit} است.',
	'diag.LIMIT_VERTICES': 'هندسهٔ «{id}» {count} رأس دارد؛ حد یک مشخصه {limit} است.',
	'diag.LIMIT_ANIMATIONS': 'صحنه {count} انیمیشن دارد؛ حد {limit} است.',
	'diag.PRES_CONTRAST': 'متن روی «{id}» در برابر پس‌زمینه کنتراست کمی دارد.',
	'diag.CAM_MULTIPLE_ACTIVE':
		'صحنه بیش از یک دوربین فعال دارد («{id}» اضافه است).',
	'diag.MATH_AXES_STEP': 'گام محور باید مثبت باشد (مقدار {step}).',

	// Runtime and tools
	'diag.RENDER_ITEM_FAILED': 'رندر مورد «{id}» ممکن نشد: {detail}',
	'diag.PREVIEW_FAILED': 'پیش‌نمایش در زمان {time} شکست خورد: {detail}',
	'diag.EXPORT_PREFLIGHT_FAILED': 'خروجی آغاز نمی‌شود: {detail}',
	'diag.AI_TURN_BUDGET': 'دستیار به حد {limit} فراخوانی ابزار رسید.',

	// App shell and studio
	'app.title': 'ادو استودیو',
	'app.loadingFonts': 'در حال بارگذاری قلم‌ها…',
	'app.fontError': 'قلم‌ها بارگذاری نشدند: {detail}',
	'studio.language': 'زبان',
	'studio.contentLanguage': 'زبان محتوا',
	'studio.play': 'پخش',
	'studio.pause': 'توقف',
	'studio.restart': 'شروع دوباره',
	'studio.speed': 'سرعت',
	'studio.loopNone': 'یک بار',
	'studio.loop': 'تکرار',
	'studio.loopReverse': 'رفت و برگشت',
	'studio.reverse': 'پخش به عقب',
	'studio.forward': 'پخش به جلو',
	'studio.time': 'زمان {time} ثانیه',
	'studio.controls': 'کنترل‌ها',
	'studio.noControls': 'این صحنه کنترل ندارد.',
	'studio.axisX': 'محور X',
	'studio.axisY': 'محور Y',
	'studio.axisZ': 'محور Z',
	'studio.revision': 'نسخه {revision}',
	'studio.sceneTree': 'درخت صحنه',
	'studio.diagnostics': 'پیا‌م‌های تشخیص',
	'studio.noDiagnostics': 'هیچ پیامی وجود ندارد.',
	'studio.compileFailed': 'صحنه کامپایل نشد. فهرست پیام‌های تشخیص را ببینید.',
	'studio.noScene': 'صحنه هیچ گره‌ای ندارد.',
	'studio.save': 'ذخیره JSON',
	'studio.load': 'بارگذاری JSON',
	'studio.examples': 'نمونه‌ها',
	'studio.chooseExample': 'یک نمونه انتخاب کنید…',
	'studio.hintDrag': 'شیء برجسته روی بوم را بکشید.',
	'studio.hintClick': 'روی شیء برجسته روی بوم کلیک کنید.',
	'studio.hintHover': 'نشانگر را روی شیء برجسته روی بوم ببرید.',
	'studio.hintDragClick': 'اشیای برجسته روی بوم را بکشید یا کلیک کنید.',
	'studio.hintPointer': 'اشیای برجسته روی بوم به نشانگر واکنش می‌دهند.',
	'studio.hintDragTarget': 'برای تغییر {label} بکشید',
	'studio.hintClickTarget': 'کلیک: {label}',
	'studio.hintHoverTarget': 'عبور نشانگر: {label}',
	'studio.loadError': 'فایل صحنه معتبر نیست: {detail}',
	'studio.aiTitle': 'دستیار هوش مصنوعی',
	'studio.aiPromptPlaceholder': 'صحنه‌ای را که می‌خواهید توصیف کنید…',
	'studio.aiSend': 'ارسال',
	'studio.aiStop': 'توقف',
	'studio.aiEmptyPrompt': 'اول یک درخواست بنویسید.',
	'studio.aiNotConfigured': 'سرویس هوش مصنوعی تنظیم نشده است. AI_API_KEY را روی سرور تنظیم کنید.',
	'studio.aiThinking': 'در حال ساختن صحنه…',
	'studio.aiPreview': 'پیش‌نمایش هوش مصنوعی',
	'studio.aiError': 'درخواست هوش مصنوعی شکست خورد: {detail}',
	'studio.missingGlyphs': 'برای بعضی نویسه‌ها در قلم‌های بارگذاری شده شکلی وجود ندارد ({count}).',
	'studio.previewAlt': 'پیش‌نمایش صحنه',
	'export.button': 'خروجی ویدیو',
	'export.title': 'خروجی ویدیو',
	'export.preset': 'پیش‌تنظیم',
	'export.mode': 'قالب',
	'export.modeVideo': 'ویدیو (MP4 / WebM جایگزین)',
	'export.modePng': 'دنباله PNG (ZIP)',
	'export.modeRecorder': 'ضبط‌کننده جایگزین',
	'export.presetStandard': 'استاندارد · 1080p30',
	'export.presetSmooth': 'روان · 1080p60',
	'export.presetCinema': 'سینمایی · 1080p24',
	'export.presetQhd': 'کیفیت QHD · 1440p30',
	'export.presetQhd60': 'کیفیت QHD · 1440p60',
	'export.summary': '{width}×{height} · {fps} فریم بر ثانیه · {frames} فریم · {duration} ثانیه',
	'export.preflightChecking': 'بررسی پشتیبانی خروجی…',
	'export.ready': 'آماده برای خروجی.',
	'export.start': 'شروع خروجی',
	'export.cancel': 'لغو',
	'export.close': 'بستن',
	'export.progress': 'خروجی فریم {frame} از {total} ({percent}٪)',
	'export.finalizing': 'نهایی‌سازی ویدیو…',
	'export.retrying': 'خروجی در تلاش {attempt} ناموفق بود. از فریم ۰ دوباره شروع می‌شود…',
	'export.recording': 'ضبط در زمان واقعی…',
	'export.done': 'خروجی کامل شد: {frames} فریم، {duration} ثانیه، {codec}، {size} کیلوبایت.',
	'export.donePng': 'خروجی کامل شد: {frames} فریم PNG در یک بسته ZIP ({size} کیلوبایت).',
	'export.cancelled': 'خروجی لغو شد.',
	'export.failed': 'خروجی ناموفق بود: {detail}',
	'export.download': 'دانلود فایل',
	'export.errorNoFrames': 'صحنه فریمی برای خروجی ندارد.',
	'export.errorCanvas': 'Canvas 2D در این مرورگر در دسترس نیست.',
	'export.errorBrowser': 'این مرورگر از این حالت خروجی پشتیبانی نمی‌کند.',
	'export.errorCodec': 'هیچ کدگذار ویدیوی پشتیبانی‌شده‌ای پیدا نشد (H.264 MP4 یا VP9 WebM).',
	'export.errorScene': 'پیش از خروجی خطاهای صحنه را برطرف کنید ({count}).',
	'export.errorGlyphs': 'خروجی متوقف شد: برای {count} نویسه در قلم‌های بارگذاری شده شکلی وجود ندارد.',
	'export.warnLong': 'این خروجی بیشتر از {minutes} دقیقه است. ممکن است حافظه زیادی مصرف کند.'
} satisfies Record<MessageKey, string>;

export default fa;
