DROP POLICY "Anyone reads active room types" ON public.room_categories;
CREATE POLICY "Visitors read active room types" ON public.room_categories FOR SELECT TO anon USING (active);
CREATE POLICY "Signed-in read room types" ON public.room_categories FOR SELECT TO authenticated USING (active OR public.is_staff((SELECT auth.uid())));

DROP POLICY "Anyone reads active rooms" ON public.physical_rooms;
CREATE POLICY "Visitors read active rooms" ON public.physical_rooms FOR SELECT TO anon USING (active);
CREATE POLICY "Signed-in read rooms" ON public.physical_rooms FOR SELECT TO authenticated USING (active OR public.is_staff((SELECT auth.uid())));

DROP POLICY "Anyone reads active rates" ON public.rate_plans;
CREATE POLICY "Visitors read active rates" ON public.rate_plans FOR SELECT TO anon USING (active);
CREATE POLICY "Signed-in read rates" ON public.rate_plans FOR SELECT TO authenticated USING (active OR public.is_staff((SELECT auth.uid())));

DROP POLICY "Anyone reads published content" ON public.site_content;
CREATE POLICY "Visitors read published content" ON public.site_content FOR SELECT TO anon USING (status = 'published');
CREATE POLICY "Signed-in read content" ON public.site_content FOR SELECT TO authenticated USING (status = 'published' OR public.is_staff((SELECT auth.uid())));

DROP POLICY "Anyone reads published FAQs" ON public.faqs;
CREATE POLICY "Visitors read published FAQs" ON public.faqs FOR SELECT TO anon USING (status = 'published');
CREATE POLICY "Signed-in read FAQs" ON public.faqs FOR SELECT TO authenticated USING (status = 'published' OR public.is_staff((SELECT auth.uid())));

DROP POLICY "Anyone reads visible photos" ON public.gallery_items;
CREATE POLICY "Visitors read visible photos" ON public.gallery_items FOR SELECT TO anon USING (visible);
CREATE POLICY "Signed-in read photos" ON public.gallery_items FOR SELECT TO authenticated USING (visible OR public.is_staff((SELECT auth.uid())));