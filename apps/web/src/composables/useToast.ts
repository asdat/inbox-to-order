import { ref } from 'vue';

const SHOWN_MS = 5000;
const toast = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;

/** One short message, shown by App.vue, so it survives a change of page. */
export function useToast() {
  const clear = () => {
    clearTimeout(timer);
    toast.value = '';
  };
  const flash = (text: string) => {
    clearTimeout(timer);
    toast.value = text;
    timer = setTimeout(clear, SHOWN_MS);
  };
  return { toast, flash, clear };
}
