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

	// App UI (I18N-002, STUDIO-001, STUDIO-005)
	'ui.appTitle': 'ادو استودیو',
	'ui.language': 'زبان',
	'ui.english': 'انگلیسی',
	'ui.persian': 'فارسی',
	'ui.sceneTree': 'درخت صحنه',
	'ui.diagnostics': 'عیب‌یابی‌ها',
	'ui.noIssues': 'مشکلی نیست',
	'ui.play': 'پخش',
	'ui.pause': 'توقف',
	'ui.time': 'زمان',
	'ui.duration': 'مدت',
	'ui.scrub': 'جایگاه زمان',
	'ui.project': 'پروژه',
	'ui.saveFile': 'ذخیرهٔ پرونده',
	'ui.openFile': 'بازکردن پرونده',
	'ui.saveBrowser': 'ذخیره در مرورگر',
	'ui.loadBrowser': 'بارگیری از مرورگر',
	'ui.savedFile': 'پروندهٔ صحنه ذخیره شد.',
	'ui.loadedFile': 'صحنه از پرونده بارگیری شد.',
	'ui.savedBrowser': 'صحنه در این مرورگر ذخیره شد.',
	'ui.loadedBrowser': 'صحنه از این مرورگر بارگیری شد.',
	'ui.noSavedScene': 'صحنهٔ ذخیره‌شده‌ای در این مرورگر نیست.',
	'ui.loadFailed': 'صحنه بارگیری نشد.',
	'ui.saveFailed': 'صحنه ذخیره نشد.',
	'ui.revision': 'نسخهٔ {n}',
	'ui.nodeCount': '{count} گره',

	// Studio assistant panel (P3)
	'ui.assistant': 'دستیار',
	'ui.aiPrompt': 'صحنه‌ای را که می‌خواهید توصیف کنید',
	'ui.aiPromptPlaceholder': 'مثال: یک کره، یک بردار پیکان و یک برچسب',
	'ui.aiRun': 'اجرای دستیار',
	'ui.aiCancel': 'لغو',
	'ui.aiRunning': 'دستیار در حال کار است…',
	'ui.aiDone': 'دستیار کار را تمام کرد.',
	'ui.aiCancelled': 'دستیار لغو شد.',
	'ui.aiStopped': 'دستیار متوقف شد: {reason}',
	'ui.aiFailed': 'درخواست دستیار شکست خورد: {detail}',
	'ui.aiNoProvider': 'هیچ سرویس هوش مصنوعی تنظیم نشده است. AI_API_KEY را در محیط سرور تنظیم کنید.',
	'ui.aiReply': 'پاسخ',
	'ui.aiToolLog': 'فراخوانی ابزارها',
	'ui.aiToolOk': 'درست',
	'ui.aiToolFailed': 'ناموفق',
	'ui.aiPreview': 'تصویر پیش‌نمایش',
	'ui.aiPreviewAlt': 'پیش‌نمایش رندرشده از دستیار'
} satisfies Record<MessageKey, string>;

export default fa;
