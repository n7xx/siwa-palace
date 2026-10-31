CREATE POLICY "Admins read site media" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'site-media' AND public.is_admin((SELECT auth.uid())));