DO $$
DECLARE
    demo_id bigint;
BEGIN
    SELECT id INTO demo_id
    FROM public.users
    WHERE email = 'lyazzat@feedback.test'
      AND linked_teacher_id IS NULL;

    IF demo_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = demo_id AND role = 'TEACHER')
        AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = demo_id AND role <> 'TEACHER')
    THEN
        DELETE FROM public.user_roles WHERE user_id = demo_id;
        DELETE FROM public.users WHERE id = demo_id;
    END IF;
END $$;
